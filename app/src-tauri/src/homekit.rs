//! Apple Home: Obsydyn as a HomeKit bridge. One switch per chosen game and one "Obsydyn" switch,
//! local only (HAP over the home network, an mDNS advert, no cloud, no account, no other software).
//!
//! The protocol lives in `hapcore`. This file is what makes it a bridge of games:
//!  - the accessories (stable accessory IDs, a config number that rises when the set or a name changes),
//!  - what a switch does (On starts the game through the same checks as every other start, Off does
//!    nothing unless the person allowed the existing graceful close),
//!  - the state of the switches (event driven: the run tracking of the app tells when a game starts or ends),
//!  - the life of the server (one instance, backoff after errors, mDNS again after a network change or a wake),
//!  - the commands of the settings page.
//!
//! Nothing is polled: the one thread waits on a condition variable and wakes up for a change, a due
//! time, or at most every 30 seconds to look at the network and the clock.

use crate::hapcore::{self as hap, Host, Pairing, Server};
use mdns_sd::{IfKind, IfPredicate, ServiceDaemon, ServiceInfo};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex, RwLock};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Emitter, Manager};

/// The key of the "Obsydyn" switch in the list of accessories.
pub const LAUNCHER: &str = "@launcher";
/// HomeKit allows 150 accessories behind one bridge, the bridge itself is one of them.
pub const MAX_BRIDGED: usize = 149;
const PORT: u16 = 47811;
/// A busy port moves to one of the next ones, so a firewall rule for this small range keeps matching.
const PORT_TRIES: u16 = 10;
const CATEGORY_BRIDGE: u8 = 2;
const TICK: Duration = Duration::from_secs(30);
/// How long a switch stays on while a game that was asked for has not shown up as running.
const PENDING: Duration = Duration::from_secs(90);
/// How long a switch that only starts something (no running state) shows On.
const MOMENTARY: Duration = Duration::from_millis(1500);
const NAME_MAX: usize = 64;
/// Open connections at once (a home has a handful of controllers).
const MAX_CONNECTIONS: usize = 64;

fn err<E: std::fmt::Display>(e: E) -> String { e.to_string() }

// ---------------------------------------------------------------- the state of the switches (no app in here)

/// What a write to a switch means.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Act {
    Launch,
    Close,
    Nothing,
}

/// Which games run, which were asked for and have not appeared yet, and which switches only blink.
#[derive(Default)]
pub struct Logic {
    running: HashSet<String>,
    pending: HashMap<String, Instant>,
    blink: HashMap<String, Instant>,
    /// switches whose shown value may have changed; the server thread sends them
    outbox: Vec<String>,
}

impl Logic {
    /// `momentary`: the switch does not report the running state, it shows On for a moment.
    pub fn value(&self, key: &str, momentary: bool) -> bool {
        if key == LAUNCHER || momentary { return self.blink.contains_key(key) }
        self.running.contains(key) || self.pending.contains_key(key)
    }

    /// A write of On or Off. A game that runs, or that was just asked for, is never started again.
    pub fn write(&mut self, key: &str, on: bool, now: Instant, momentary: bool, off_closes: bool) -> Act {
        if key == LAUNCHER {
            if !on { return Act::Nothing }
            self.blink.insert(key.into(), now + MOMENTARY);
            return Act::Launch;
        }
        if !on {
            return if !momentary && off_closes && self.running.contains(key) { Act::Close } else { Act::Nothing };
        }
        if momentary { self.blink.insert(key.into(), now + MOMENTARY); }
        if self.running.contains(key) || self.pending.contains_key(key) { return Act::Nothing }
        self.pending.insert(key.into(), now + PENDING);
        Act::Launch
    }

    /// The start was refused or failed: the switch goes back to off.
    pub fn refused(&mut self, key: &str) {
        self.pending.remove(key);
        self.blink.remove(key);
        self.outbox.push(key.into());
    }

    /// The games that run now (from the run tracking). Returns whether anything changed.
    pub fn set_running(&mut self, now_running: HashSet<String>) -> bool {
        if now_running == self.running { return false }
        let changed: Vec<String> = now_running.symmetric_difference(&self.running).cloned().collect();
        for k in &changed {
            if now_running.contains(k) { self.pending.remove(k); }
            self.outbox.push(k.clone());
        }
        self.running = now_running;
        true
    }

    /// Takes the switches whose time is up (a start that never showed, a blink over) and those to send.
    pub fn due(&mut self, now: Instant) -> Vec<String> {
        let mut out = std::mem::take(&mut self.outbox);
        let (p, b): (Vec<String>, Vec<String>) = (
            self.pending.iter().filter(|(_, t)| **t <= now).map(|(k, _)| k.clone()).collect(),
            self.blink.iter().filter(|(_, t)| **t <= now).map(|(k, _)| k.clone()).collect(),
        );
        for k in p { self.pending.remove(&k); out.push(k) }
        for k in b { self.blink.remove(&k); out.push(k) }
        out.sort();
        out.dedup();
        out
    }

    pub fn next_due(&self) -> Option<Instant> {
        self.pending.values().chain(self.blink.values()).min().copied()
    }

    pub fn has_work(&self) -> bool { !self.outbox.is_empty() }
}

static LOGIC: LazyLock<Mutex<Logic>> = LazyLock::new(|| Mutex::new(Logic::default()));

/// The run tracking of the app tells which games run now. Cheap, takes no lock of the app, never blocks.
pub fn note_runs<'a>(games: impl Iterator<Item = &'a str>) {
    let now: HashSet<String> = games.map(String::from).collect();
    let changed = LOGIC.lock().map(|mut l| l.set_running(now)).unwrap_or(false);
    if changed { poke() }
}

// ---------------------------------------------------------------- accessories

#[derive(Clone, PartialEq, Debug)]
pub struct Acc {
    pub aid: u64,
    pub key: String,
    pub name: String,
}

/// Accessory IDs that never change for a game and are never used twice (1 is the bridge).
#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct Aids {
    next: u64,
    map: BTreeMap<String, u64>,
}

impl Aids {
    pub fn id_for(&mut self, key: &str) -> u64 {
        if let Some(a) = self.map.get(key) { return *a }
        let a = self.next.max(2);
        self.next = a + 1;
        self.map.insert(key.into(), a);
        a
    }
}

/// A name the Home app accepts: letters, numbers, spaces, apostrophes and common punctuation, a letter or
/// number at both ends (the rule HAP-NodeJS warns about: other names can stop an accessory from being
/// added), one space between words, at most 64 characters.
pub fn clean_name(s: &str) -> String {
    let t: String = s.chars().map(|c| match c {
        '+' => '&',
        c if c.is_alphanumeric() || "\u{2019}'&!._:;()/,-".contains(c) => c,
        _ => ' ',
    }).collect();
    // brackets that lose their partner at an end of the name go altogether
    let tidy = |t: &str| -> String {
        let t: String = t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(NAME_MAX).collect();
        t.trim_matches(|c: char| !c.is_alphanumeric()).to_string()
    };
    let mut out = tidy(&t);
    if out.matches('(').count() != out.matches(')').count() { out = tidy(&t.replace(['(', ')'], " ")) }
    if out.is_empty() { "Game".into() } else { out }
}

/// The accessories: the "Obsydyn" switch first (when wanted), then the chosen installed games in the order
/// of `games`, up to the limit of HomeKit. `true` when some were left out.
pub fn plan(games: &[(String, String)], selected: &[String], launcher: bool, aids: &mut Aids) -> (Vec<Acc>, bool) {
    let mut out = Vec::new();
    if launcher { out.push(Acc { aid: aids.id_for(LAUNCHER), key: LAUNCHER.into(), name: "Obsydyn".into() }) }
    let want: HashSet<&String> = selected.iter().collect();
    let mut cut = false;
    for (id, title) in games {
        if !want.contains(id) { continue }
        if out.len() >= MAX_BRIDGED { cut = true; break }
        out.push(Acc { aid: aids.id_for(id), key: id.clone(), name: clean_name(title) });
    }
    (out, cut)
}

/// A short fingerprint of what the bridge shows; the config number rises when it changes.
pub fn layout_hash(bridge: &str, accs: &[Acc]) -> String {
    // the firmware too: a controller keeps its copy of the accessories until the config number rises
    let mut s = format!("{bridge}\n{}\n", firmware());
    for a in accs { s += &format!("{}|{}|{}\n", a.aid, a.key, a.name) }
    hap::hex(&hap::sha512(&[s.as_bytes()])[..16])
}

fn firmware() -> String { env!("CARGO_PKG_VERSION").split('-').next().unwrap_or("0.1.0").to_string() }

fn chr(iid: u64, t: &str, perms: &[&str], format: &str, desc: &str, value: Option<Value>) -> Value {
    let mut c = json!({"iid": iid, "type": t, "perms": perms, "format": format, "description": desc});
    if let Some(v) = value { c["value"] = v }
    c
}

fn info_service(name: &str, serial: &str) -> Value {
    json!({"iid": 1, "type": "3E", "characteristics": [
        chr(2, "14", &["pw"], "bool", "Identify", None),
        chr(3, "20", &["pr"], "string", "Manufacturer", Some(json!("Obsydyn"))),
        chr(4, "21", &["pr"], "string", "Model", Some(json!("Obsydyn Bridge"))),
        chr(5, "23", &["pr"], "string", "Name", Some(json!(name))),
        chr(6, "30", &["pr"], "string", "Serial Number", Some(json!(serial))),
        chr(7, "52", &["pr"], "string", "Firmware Revision", Some(json!(firmware()))),
    ]})
}

/// The whole `accessories` array of the bridge. `on(key)` tells whether a switch is on.
pub fn accessories_json(bridge: &str, device_id: &str, accs: &[Acc], on: &dyn Fn(&str) -> bool) -> Value {
    let serial = device_id.replace(':', "");
    let mut list = vec![json!({"aid": 1, "services": [
        info_service(bridge, &serial),
        json!({"iid": 8, "type": "A2", "characteristics": [chr(9, "37", &["pr"], "string", "Version", Some(json!("1.1.0")))]}),
    ]})];
    for a in accs {
        list.push(json!({"aid": a.aid, "services": [
            info_service(&a.name, &format!("{serial}-{}", a.aid)),
            json!({"iid": 8, "type": "49", "primary": true, "characteristics": [
                chr(9, "25", &["pr", "pw", "ev"], "bool", "On", Some(json!(on(&a.key)))),
                chr(10, "23", &["pr"], "string", "Name", Some(json!(a.name))),
            ]}),
        ]}));
    }
    Value::Array(list)
}

// ---------------------------------------------------------------- what is saved

#[derive(Serialize, Deserialize, Clone)]
struct SavedPairing {
    id: String,
    ltpk: String,
    admin: bool,
}

/// The identity of the bridge, its controllers and the config number. Secret: the file is private to the user.
#[derive(Serialize, Deserialize, Clone)]
pub struct Saved {
    device_id: String,
    ltsk: String,
    setup_code: String,
    setup_id: String,
    config: u32,
    layout: String,
    pairings: Vec<SavedPairing>,
}

impl Saved {
    fn fresh() -> Saved {
        let id = hap::Identity::generate();
        Saved { device_id: id.device_id, ltsk: hap::hex(&id.ltsk), setup_code: id.setup_code, setup_id: id.setup_id, config: 1, layout: String::new(), pairings: Vec::new() }
    }

    fn identity(&self) -> Option<hap::Identity> {
        let ltsk = <[u8; 32]>::try_from(hap::unhex(&self.ltsk)?).ok()?;
        if !hap::code_allowed(&self.setup_code.replace('-', "")) { return None }
        Some(hap::Identity { device_id: self.device_id.clone(), ltsk, setup_code: self.setup_code.clone(), setup_id: self.setup_id.clone() })
    }

    fn pairings(&self) -> Vec<Pairing> {
        self.pairings.iter().filter_map(|p| Some(Pairing { id: p.id.clone(), ltpk: <[u8; 32]>::try_from(hap::unhex(&p.ltpk)?).ok()?, admin: p.admin })).collect()
    }

    fn set_pairings(&mut self, list: &[Pairing]) {
        self.pairings = list.iter().map(|p| SavedPairing { id: p.id.clone(), ltpk: hap::hex(&p.ltpk), admin: p.admin }).collect();
    }

    /// New keys, a new code and no controllers; the config number goes up so controllers look again.
    fn regenerate(&mut self) {
        let keep = self.config;
        *self = Saved::fresh();
        self.config = keep.checked_add(1).unwrap_or(1);
    }
}

static FILES: Mutex<()> = Mutex::new(());

/// Writes a file only the user can read: a temporary file, then a rename.
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let tmp = path.with_extension("tmp");
    {
        let mut opts = std::fs::OpenOptions::new();
        opts.write(true).create(true).truncate(true);
        #[cfg(unix)]
        { use std::os::unix::fs::OpenOptionsExt; opts.mode(0o600); }
        let mut f = opts.open(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    // on Windows the app data folder already belongs to this user only, and the file inherits that
    std::fs::rename(&tmp, path)
}

/// The last identity that was read or made, for a moment when the file can not be read.
static LAST: Mutex<Option<Saved>> = Mutex::new(None);

fn load_or_create(dir: &Path) -> Saved { load_state(dir).0 }

/// The saved identity, and whether the file may be written. A file that is not there gets a new
/// identity. A damaged one is first renamed to `homekit.json.bad-<time>` (the old keys stay recoverable).
/// A file that can not be read for another reason (locked, no permission) must not be replaced by a
/// new identity: the last known one is used and nothing is written.
fn load_state(dir: &Path) -> (Saved, bool) {
    let path = dir.join("homekit.json");
    let remember = |s: &Saved| *LAST.lock().unwrap_or_else(|e| e.into_inner()) = Some(s.clone());
    match std::fs::read(&path) {
        Ok(b) => {
            if let Some(s) = serde_json::from_slice::<Saved>(&b).ok().filter(|s| s.identity().is_some()) { remember(&s); return (s, true) }
            let bad = path.with_extension(format!("json.bad-{}", SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)));
            if let Err(e) = std::fs::rename(&path, &bad) {
                eprintln!("homekit: the saved keys are damaged and could not be set aside: {e}");
                let keep = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone();
                return (keep.unwrap_or_else(Saved::fresh), false);
            }
            eprintln!("homekit: the saved keys were damaged, a copy is in {}", bad.display());
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => {
            eprintln!("homekit: the saved keys could not be read: {e}");
            let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
            return (last.get_or_insert_with(Saved::fresh).clone(), false);
        }
    }
    let s = Saved::fresh();
    let _ = std::fs::create_dir_all(dir);
    if let Err(e) = write_private(&path, &serde_json::to_vec_pretty(&s).unwrap_or_default()) { eprintln!("homekit: could not save the keys: {e}") }
    remember(&s);
    (s, true)
}

/// Changes the saved identity, controllers or config number under one lock and writes the file again.
fn update<R>(dir: &Path, f: impl FnOnce(&mut Saved) -> R) -> R {
    let _g = FILES.lock().unwrap_or_else(|e| e.into_inner());
    let (mut s, writable) = load_state(dir);
    let before = serde_json::to_vec_pretty(&s).unwrap_or_default();
    let r = f(&mut s);
    let after = serde_json::to_vec_pretty(&s).unwrap_or_default();
    // looked at on every tick: the disk is only touched for a real change
    if writable && after != before { if let Err(e) = write_private(&dir.join("homekit.json"), &after) { eprintln!("homekit: could not save: {e}") } }
    r
}

fn aids_update<R>(dir: &Path, f: impl FnOnce(&mut Aids) -> R) -> R {
    let _g = FILES.lock().unwrap_or_else(|e| e.into_inner());
    let path = dir.join("homekit_aids.json");
    let mut a: Aids = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let before = a.clone();
    let r = f(&mut a);
    if a != before { if let Err(e) = write_private(&path, &serde_json::to_vec_pretty(&a).unwrap_or_default()) { eprintln!("homekit: could not save the accessory IDs: {e}") } }
    r
}

// ---------------------------------------------------------------- settings of the app

type St<'a> = tauri::State<'a, Mutex<crate::App>>;

fn setting(app: &AppHandle, key: &str) -> Option<String> {
    let st: St = app.state();
    let a = st.lock().ok()?;
    a.store.get_setting(None, key).ok().flatten()
}

fn set_setting(app: &AppHandle, key: &str, value: &str) -> Result<(), String> {
    let st: St = app.state();
    let a = st.lock().map_err(err)?;
    a.store.set_setting(None, key, value).map_err(err)
}

fn flag(app: &AppHandle, key: &str, default: bool) -> bool {
    match setting(app, key).as_deref() { Some("true") => true, Some("false") => false, _ => default }
}

fn id_list(app: &AppHandle, key: &str) -> Vec<String> {
    setting(app, key).and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default()
}

fn bridge_name(app: &AppHandle) -> String {
    clean_name(&setting(app, "homekit_name").filter(|n| !n.trim().is_empty()).unwrap_or_else(|| "Obsydyn".into()))
}

/// Installed games by title: (id, title).
fn installed(app: &AppHandle) -> Vec<(String, String)> {
    let st: St = app.state();
    let Ok(a) = st.lock() else { return Vec::new() };
    let mut v: Vec<(String, String)> = a.store.list_games().unwrap_or_default().into_iter().filter(|g| g.installed).map(|g| (g.id.0, g.title)).collect();
    v.sort_by(|x, y| x.1.to_lowercase().cmp(&y.1.to_lowercase()));
    v
}

fn active_profile(app: &AppHandle) -> i64 {
    let st: St = app.state();
    let Ok(a) = st.lock() else { return 0 };
    a.store.get_setting(None, "last_profile").ok().flatten().and_then(|s| s.parse().ok())
        .or_else(|| a.store.list_profiles().ok().and_then(|p| p.first().and_then(|p| p.id.as_ref().map(|i| i.0))))
        .unwrap_or(0)
}

// ---------------------------------------------------------------- the host of the protocol

struct Model {
    name: String,
    accs: Vec<Acc>,
    momentary: bool,
    off_closes: bool,
    truncated: bool,
}

pub struct BridgeHost {
    app: AppHandle,
    dir: PathBuf,
    device_id: String,
    model: RwLock<Model>,
}

impl BridgeHost {
    fn on(&self, key: &str) -> bool {
        let momentary = self.model.read().map(|m| m.momentary).unwrap_or(false);
        LOGIC.lock().map(|l| l.value(key, momentary)).unwrap_or(false)
    }

    /// Reads the settings and the library, saves what changed (new games, accessory IDs, the config number).
    /// Returns (config number, bridge name).
    fn resync(&self) -> (u32, String) {
        let app = &self.app;
        let games = installed(app);
        let mut selected = id_list(app, "homekit_games");
        if flag(app, "homekit_auto_new", false) {
            let mut known: HashSet<String> = id_list(app, "homekit_known").into_iter().collect();
            let fresh: Vec<String> = games.iter().map(|g| g.0.clone()).filter(|id| !known.contains(id)).collect();
            if !fresh.is_empty() {
                known.extend(fresh.iter().cloned());
                selected.extend(fresh);
                let mut k: Vec<String> = known.into_iter().collect();
                k.sort();
                let _ = set_setting(app, "homekit_known", &serde_json::to_string(&k).unwrap_or_default());
                let _ = set_setting(app, "homekit_games", &serde_json::to_string(&selected).unwrap_or_default());
            }
        }
        let name = bridge_name(app);
        let (accs, truncated) = aids_update(&self.dir, |aids| plan(&games, &selected, flag(app, "homekit_launcher", true), aids));
        let hash = layout_hash(&name, &accs);
        let config = update(&self.dir, |s| {
            if s.layout != hash {
                if !s.layout.is_empty() { s.config = s.config.checked_add(1).unwrap_or(1) }
                s.layout = hash;
            }
            s.config
        });
        if let Ok(mut m) = self.model.write() {
            *m = Model { name: name.clone(), accs, momentary: !flag(app, "homekit_running", true), off_closes: flag(app, "homekit_off_closes", false), truncated };
        }
        (config, name)
    }

    fn acc(&self, aid: u64) -> Option<Acc> {
        self.model.read().ok()?.accs.iter().find(|a| a.aid == aid).cloned()
    }

    /// A switch was turned on or off in the Home app.
    fn switch(&self, acc: &Acc, on: bool) {
        let (momentary, off_closes) = self.model.read().map(|m| (m.momentary, m.off_closes)).unwrap_or((false, false));
        let act = LOGIC.lock().map(|mut l| l.write(&acc.key, on, Instant::now(), momentary, off_closes)).unwrap_or(Act::Nothing);
        match act {
            Act::Nothing => {}
            Act::Launch if acc.key == LAUNCHER => show_launcher(&self.app),
            Act::Launch => { let (app, key) = (self.app.clone(), acc.key.clone()); std::thread::spawn(move || start_game(&app, &key)); }
            Act::Close => close_game(&self.app, &acc.key),
        }
        // what the switch really shows may differ from what was asked (Off on a game that keeps running,
        // a refusal later): the Home app is told once the answer to this write has gone out
        let shown = self.on(&acc.key);
        if shown != on { if let Ok(mut l) = LOGIC.lock() { l.outbox.push(acc.key.clone()) } poke() }
    }
}

/// Brings Obsydyn to the front, the same as `POST /open` of the local API.
fn show_launcher(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.unminimize(); let _ = w.set_focus(); }
}

/// The start of a game, with the checks of the normal start (profile rules, approval, bedtime, daily time).
/// A refusal puts the switch back to off and is written to the log; nothing is shown on screen for it.
fn start_game(app: &AppHandle, game: &str) {
    let profile = active_profile(app);
    let st: St = app.state();
    let res = crate::plan_launch(&st, game, profile, false, None);
    let why = match res {
        Ok(Ok(_)) => {
            // the interface starts it, as for the local API: the launch screen, trophies, the button helper
            if app.emit("api-start", game.to_string()).is_err() { Some("the interface did not take the start".to_string()) } else { None }
        }
        Ok(Err(r)) if r.status == "already_running" => None,
        Ok(Err(r)) => Some(format!("{} ({})", r.message, r.status)),
        Err(e) => Some(e),
    };
    if let Some(why) = why {
        eprintln!("homekit: the start of {game} was refused: {why}");
        if let Ok(mut l) = LOGIC.lock() { l.refused(game) }
        poke();
    }
}

/// Off with the setting "Off closes the game": the existing graceful close, never a forced one.
fn close_game(app: &AppHandle, game: &str) {
    let st: St = app.state();
    let Ok(mut a) = st.lock() else { return };
    if let Some(r) = a.runs.get_mut(game) {
        if let Err(e) = r.handle.request_quit() { eprintln!("homekit: could not close {game}: {e}") }
    }
}

impl Host for BridgeHost {
    fn accessories(&self) -> Value {
        let Ok(m) = self.model.read() else { return json!([]) };
        let logic = LOGIC.lock().unwrap_or_else(|e| e.into_inner());
        accessories_json(&m.name, &self.device_id, &m.accs, &|k| logic.value(k, m.momentary))
    }

    fn read(&self, aid: u64, iid: u64) -> Option<Value> {
        let m = self.model.read().ok()?;
        let serial = self.device_id.replace(':', "");
        let (name, serial) = if aid == 1 { (m.name.clone(), serial) } else {
            let a = m.accs.iter().find(|a| a.aid == aid)?;
            (a.name.clone(), format!("{serial}-{aid}"))
        };
        match iid {
            3 => Some(json!("Obsydyn")),
            4 => Some(json!("Obsydyn Bridge")),
            5 => Some(json!(name)),
            6 => Some(json!(serial)),
            7 => Some(json!(firmware())),
            9 if aid == 1 => Some(json!("1.1.0")),
            9 => { let key = m.accs.iter().find(|a| a.aid == aid)?.key.clone(); let mo = m.momentary; Some(json!(LOGIC.lock().ok()?.value(&key, mo))) }
            10 if aid != 1 => Some(json!(name)),
            _ => None,
        }
    }

    fn write(&self, aid: u64, iid: u64, value: &Value) -> Result<(), i32> {
        if iid == 2 && (aid == 1 || self.acc(aid).is_some()) { return Ok(()) } // identify
        let acc = self.acc(aid).ok_or(-70409)?;
        if iid != 9 { return Err(if iid == 0 || iid > 10 { -70409 } else { -70404 }) }
        let on = match value { Value::Bool(b) => *b, Value::Number(n) => match n.as_i64() { Some(0) => false, Some(1) => true, _ => return Err(-70410) }, _ => return Err(-70410) };
        self.switch(&acc, on);
        Ok(())
    }

    fn can_notify(&self, aid: u64, iid: u64) -> bool { iid == 9 && self.acc(aid).is_some() }

    fn pairings_changed(&self, list: &[Pairing]) {
        update(&self.dir, |s| s.set_pairings(list));
        mark_dirty();
    }

    fn log(&self, msg: &str) { eprintln!("homekit: {msg}") }
}

// ---------------------------------------------------------------- the one running instance

/// What the thread of the server waits on.
struct Ctl {
    stop: AtomicBool,
    restart: AtomicBool,
    dirty: AtomicBool,
    done: AtomicBool,
    m: Mutex<()>,
    cv: Condvar,
}

impl Ctl {
    fn new() -> Arc<Ctl> {
        Arc::new(Ctl { stop: AtomicBool::new(false), restart: AtomicBool::new(false), dirty: AtomicBool::new(true), done: AtomicBool::new(false), m: Mutex::new(()), cv: Condvar::new() })
    }

    fn wake(&self) {
        let _g = self.m.lock().unwrap_or_else(|e| e.into_inner());
        self.cv.notify_all();
    }

    fn wanted(&self) -> bool {
        self.stop.load(Ordering::SeqCst) || self.restart.load(Ordering::SeqCst) || self.dirty.load(Ordering::SeqCst)
            || LOGIC.lock().map(|l| l.has_work()).unwrap_or(false)
    }

    /// A plain sleep that a stop or a restart cuts short (used while waiting after an error).
    fn nap(&self, d: Duration) {
        let g = self.m.lock().unwrap_or_else(|e| e.into_inner());
        if self.stop.load(Ordering::SeqCst) || self.restart.load(Ordering::SeqCst) { return }
        let _ = self.cv.wait_timeout(g, d);
    }

    /// Waits for a change or the time, whichever comes first.
    fn wait(&self, d: Duration) {
        let g = self.m.lock().unwrap_or_else(|e| e.into_inner());
        if self.wanted() { return }
        let _ = self.cv.wait_timeout(g, d);
    }
}

struct Active {
    server: Arc<Server>,
    host: Arc<BridgeHost>,
}

static CTL: Mutex<Option<Arc<Ctl>>> = Mutex::new(None);
static ACTIVE: Mutex<Option<Arc<Active>>> = Mutex::new(None);
static STATUS: Mutex<Status> = Mutex::new(Status { state: "off", error: String::new(), detail: String::new(), port: 0 });

struct Status {
    state: &'static str,
    error: String,
    detail: String,
    port: u16,
}

fn set_status(state: &'static str, error: &str, detail: &str, port: u16) {
    if let Ok(mut s) = STATUS.lock() { *s = Status { state, error: error.into(), detail: detail.into(), port } }
}

fn poke() {
    if let Some(c) = CTL.lock().ok().and_then(|c| c.clone()) { c.wake() }
}

fn mark_dirty() {
    if let Some(c) = CTL.lock().ok().and_then(|c| c.clone()) { c.dirty.store(true, Ordering::SeqCst); c.wake() }
}

/// Starts the bridge when it is not running. Only one instance exists.
pub fn start(app: AppHandle) {
    let mut slot = CTL.lock().unwrap_or_else(|e| e.into_inner());
    if slot.is_some() { return }
    let ctl = Ctl::new();
    *slot = Some(ctl.clone());
    set_status("starting", "", "", 0);
    std::thread::Builder::new().name("homekit".into()).spawn(move || supervise(app, ctl)).ok();
}

/// Stops it and waits (a few seconds at most) until the port is closed and the advert withdrawn.
pub fn stop() {
    let ctl = CTL.lock().unwrap_or_else(|e| e.into_inner()).take();
    let Some(ctl) = ctl else { return };
    ctl.stop.store(true, Ordering::SeqCst);
    ctl.wake();
    for _ in 0..150 {
        if ctl.done.load(Ordering::SeqCst) { break }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// At the start of the app: on when the setting says so.
pub fn autostart(app: AppHandle) {
    if setting(&app, "homekit").as_deref() == Some("on") { start(app) }
}

fn supervise(app: AppHandle, ctl: Arc<Ctl>) {
    let mut wait = 2u64;
    while !ctl.stop.load(Ordering::SeqCst) {
        let began = Instant::now();
        match run_once(&app, &ctl) {
            Ok(()) => wait = 2,
            Err((code, detail)) => {
                eprintln!("homekit: {code}: {detail}");
                set_status("error", &code, &detail, 0);
                // a run that lasted a while was healthy: the wait starts again from the beginning
                if began.elapsed() > Duration::from_secs(120) { wait = 2 }
                let until = Instant::now() + Duration::from_secs(wait);
                while Instant::now() < until && !ctl.stop.load(Ordering::SeqCst) && !ctl.restart.load(Ordering::SeqCst) { ctl.nap(Duration::from_millis(500)) }
                wait = (wait * 2).min(60);
            }
        }
        ctl.restart.store(false, Ordering::SeqCst);
    }
    // a newer instance may already have taken over (turned off and on again quickly): leave its state alone
    if CTL.lock().map(|c| c.as_ref().map(|c| Arc::ptr_eq(c, &ctl)).unwrap_or(true)).unwrap_or(true) { set_status("off", "", "", 0) }
    ctl.done.store(true, Ordering::SeqCst);
}

fn bind() -> Result<(TcpListener, u16), (String, String)> {
    bind_first((PORT..PORT + PORT_TRIES).chain([0]))
}

/// The first of these ports that can be opened (0: any free one). IPv4 only, as the advert is.
fn bind_first(ports: impl Iterator<Item = u16>) -> Result<(TcpListener, u16), (String, String)> {
    let mk = |e: std::io::Error| {
        let code = match e.kind() { std::io::ErrorKind::PermissionDenied => "port_denied", std::io::ErrorKind::AddrInUse => "port_busy", _ => "port_failed" };
        (code.to_string(), e.to_string())
    };
    let mut last = std::io::Error::from(std::io::ErrorKind::AddrInUse);
    for p in ports {
        match TcpListener::bind(("0.0.0.0", p)) {
            Ok(l) => {
                let port = l.local_addr().map_err(mk)?.port();
                return Ok((l, port));
            }
            // taken, or reserved by the system (Windows): the next one
            Err(e) if matches!(e.kind(), std::io::ErrorKind::AddrInUse | std::io::ErrorKind::PermissionDenied) => last = e,
            Err(e) => return Err(mk(e)),
        }
    }
    Err(mk(last))
}

// ---------------------------------------------------------------- the firewall (looked at, never changed)

/// Asks the host what firewall runs. firewalld is only queried when polkit allows that without asking
/// (`pkcheck` without user interaction), so no password prompt can ever appear.
const FIREWALL_PROBE: &str = "if systemctl is-active --quiet firewalld 2>/dev/null; then echo firewalld; \
if pkcheck --action-id org.fedoraproject.FirewallD1.info --process $$ >/dev/null 2>&1; then \
p=$(firewall-cmd --list-ports 2>/dev/null) && echo \"ports=$p\"; \
firewall-cmd --query-service=mdns >/dev/null 2>&1; echo \"mdns=$?\"; fi; \
elif grep -qs '^ENABLED=yes' /etc/ufw/ufw.conf; then echo ufw; fi";

/// Whether a `--list-ports` line ("1025-65535/tcp 80/tcp") holds the port.
fn ports_cover(list: &str, port: u16, proto: &str) -> bool {
    list.split_whitespace().filter_map(|t| t.split_once('/')).filter(|(_, p)| *p == proto).any(|(range, _)| {
        let (from, to) = range.split_once('-').unwrap_or((range, range));
        matches!((from.parse::<u16>(), to.parse::<u16>()), (Ok(a), Ok(b)) if a <= port && port <= b)
    })
}

/// The commands to show for what the probe reported. Nothing when no firewall runs or it is already open;
/// both rules when firewalld runs but could not be asked.
pub fn firewall_advice(report: &str, port: u16) -> Vec<String> {
    let lines: Vec<&str> = report.lines().map(str::trim).collect();
    match lines.first() {
        Some(&"ufw") => vec![format!("sudo ufw allow {port}/tcp"), "sudo ufw allow 5353/udp".into()],
        Some(&"firewalld") => {
            let ports = lines.iter().find_map(|l| l.strip_prefix("ports=")).unwrap_or("");
            let tcp = ports_cover(ports, port, "tcp");
            let mdns = lines.contains(&"mdns=0") || ports_cover(ports, 5353, "udp");
            let mut out = Vec::new();
            if !tcp { out.push(format!("sudo firewall-cmd --permanent --add-port={port}/tcp")) }
            if !mdns { out.push("sudo firewall-cmd --permanent --add-service=mdns".into()) }
            if !out.is_empty() { out.push("sudo firewall-cmd --reload".into()) }
            out
        }
        _ => Vec::new(),
    }
}

/// Runs the probe with a short limit.
fn probe_firewall() -> String {
    use std::io::Read;
    use std::process::Stdio;
    let mut c = obsydyn_core::host::command("sh");
    c.args(["-c", FIREWALL_PROBE]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    let Ok(mut child) = c.spawn() else { return String::new() };
    let until = Instant::now() + Duration::from_secs(3);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(50)),
            _ => { let _ = child.kill(); let _ = child.wait(); return String::new() }
        }
    }
    let mut out = String::new();
    if let Some(mut o) = child.stdout.take() { let _ = o.read_to_string(&mut out); }
    out
}

/// The advice for this PC (Linux only), asked at most once a minute: the settings page refreshes often.
fn firewall_hint(port: u16) -> Vec<String> {
    static CACHE: Mutex<Option<(Instant, u16, Vec<String>)>> = Mutex::new(None);
    if !cfg!(target_os = "linux") { return Vec::new() }
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((at, p, v)) = cache.as_ref() { if *p == port && at.elapsed() < Duration::from_secs(60) { return v.clone() } }
    let v = firewall_advice(&probe_firewall(), port);
    *cache = Some((Instant::now(), port, v.clone()));
    v
}

/// The address this PC uses to reach the network, without sending anything. A change means a new network.
fn local_ip() -> Option<std::net::IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    s.local_addr().ok().map(|a| a.ip())
}

/// Interfaces of containers, virtual machines and VPNs: no controller of the home is behind them.
fn virtual_interface(name: &str) -> bool {
    const PREFIXES: [&str; 11] = ["docker", "br-", "veth", "virbr", "podman", "cni", "waydroid", "tailscale", "zt", "vmnet", "vboxnet"];
    PREFIXES.iter().any(|p| name.starts_with(p))
}

/// The instance name of the advert: one DNS label, so no dots and at most 63 bytes.
fn instance_name(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars().filter(|c| !matches!(c, '.' | '\\')) {
        if out.len() + c.len_utf8() > 63 { break }
        out.push(c);
    }
    out.trim_end().to_string()
}

fn txt_records(config: u32, paired: bool, device_id: &str, setup_id: &str) -> Vec<(String, String)> {
    vec![
        ("c#".into(), config.to_string()), ("ff".into(), "0".into()), ("id".into(), device_id.into()), ("md".into(), "Obsydyn Bridge".into()),
        ("pv".into(), "1.1".into()), ("s#".into(), "1".into()), ("sf".into(), if paired { "0" } else { "1" }.into()), ("ci".into(), CATEGORY_BRIDGE.to_string()),
        ("sh".into(), hap::setup_hash(setup_id, device_id)),
    ]
}

/// The mDNS advert `_hap._tcp`, made again from nothing when the network changed.
#[derive(Default)]
struct Advert {
    daemon: Option<ServiceDaemon>,
    fullname: String,
    instance: String,
}

impl Advert {
    /// A change of the TXT record alone (`sf` after pairing, `c#`) is announced over the running advert:
    /// withdrawing it first would take the bridge away from the controller that is just finishing to pair.
    /// `fresh` starts over (another network, back from sleep).
    fn publish(&mut self, name: &str, device_id: &str, port: u16, txt: &[(&str, &str)], fresh: bool) -> Result<(), String> {
        let instance = instance_name(name);
        let host = format!("Obsydyn-{}.local.", device_id.replace(':', ""));
        let mut info = ServiceInfo::new("_hap._tcp.local.", &instance, &host, "", port, txt).map_err(err)?.enable_addr_auto();
        if let Some(d) = self.daemon.as_ref().filter(|_| !fresh && self.instance == instance) {
            // the names are already ours: no new probing, so no pause in the answers
            info.set_requires_probe(false);
            return d.register(info).map_err(err);
        }
        self.stop();
        let d = ServiceDaemon::new().map_err(err)?;
        let _ = d.set_ip_check_interval(30);
        // the port listens on IPv4 only, so only IPv4 addresses may be announced: an iPhone that is given an
        // IPv6 address tries it first and finds nothing there
        d.disable_interface(IfKind::IPv6).map_err(err)?;
        d.disable_interface(IfKind::Predicate(IfPredicate::new(|i| virtual_interface(&i.name)))).map_err(err)?;
        self.fullname = info.get_fullname().to_string();
        d.register(info).map_err(err)?;
        self.instance = instance;
        self.daemon = Some(d);
        Ok(())
    }

    fn stop(&mut self) {
        if let Some(d) = self.daemon.take() {
            if let Ok(rx) = d.unregister(&self.fullname) { let _ = rx.recv_timeout(Duration::from_secs(1)); }
            if let Ok(rx) = d.shutdown() { let _ = rx.recv_timeout(Duration::from_secs(2)); }
        }
    }
}

type Failure = (String, String);

fn run_once(app: &AppHandle, ctl: &Arc<Ctl>) -> Result<(), Failure> {
    let dir = app.path().app_data_dir().map_err(|e| ("data_dir".to_string(), e.to_string()))?;
    let _ = std::fs::create_dir_all(&dir);
    set_status("starting", "", "", 0);
    let saved = update(&dir, |s| s.clone());
    let identity = saved.identity().ok_or_else(|| ("keys".to_string(), "the saved keys are not usable".to_string()))?;
    let (listener, port) = bind()?;
    let host = Arc::new(BridgeHost { app: app.clone(), dir: dir.clone(), device_id: identity.device_id.clone(), model: RwLock::new(Model { name: String::new(), accs: Vec::new(), momentary: false, off_closes: false, truncated: false }) });
    let server = Server::new(identity.clone(), saved.pairings(), host.clone());
    host.resync();
    *ACTIVE.lock().unwrap_or_else(|e| e.into_inner()) = Some(Arc::new(Active { server: server.clone(), host: host.clone() }));

    // the accept loop sleeps in accept(); a failure wakes the supervisor
    let broken = Arc::new(AtomicBool::new(false));
    // belongs to this run only: the flags of `ctl` may be reset for the next run before accept() returns
    let over = Arc::new(AtomicBool::new(false));
    let accept = {
        let (server, ctl, broken, over) = (server.clone(), ctl.clone(), broken.clone(), over.clone());
        let open = Arc::new(AtomicUsize::new(0));
        std::thread::Builder::new().name("homekit-accept".into()).spawn(move || {
            let mut failures = 0;
            for s in listener.incoming() {
                if over.load(Ordering::SeqCst) { break }
                match s {
                    Ok(s) => {
                        failures = 0;
                        if open.load(Ordering::SeqCst) >= MAX_CONNECTIONS { continue }
                        open.fetch_add(1, Ordering::SeqCst);
                        let (sv, open) = (server.clone(), open.clone());
                        std::thread::spawn(move || { sv.serve(s); open.fetch_sub(1, Ordering::SeqCst); });
                    }
                    Err(e) => {
                        failures += 1;
                        eprintln!("homekit: accept failed: {e}");
                        if failures > 20 { broken.store(true, Ordering::SeqCst); ctl.wake(); break }
                        std::thread::sleep(Duration::from_millis(200));
                    }
                }
            }
        }).ok()
    };

    set_status("running", "", "", port);
    eprintln!("homekit: bridge is up on port {port}");
    let mut advert = Advert::default();
    let mut published: Option<(String, String)> = None;
    let (mut last_ip, mut last_tick, mut last_sync) = (local_ip(), SystemTime::now(), Instant::now());
    let (mut force, mut first) = (true, true);
    let mut result: Result<(), Failure> = Ok(());

    loop {
        if ctl.stop.load(Ordering::SeqCst) || ctl.restart.load(Ordering::SeqCst) { break }
        if broken.load(Ordering::SeqCst) { result = Err(("accept".into(), "the network port stopped answering".into())); break }
        let now = Instant::now();

        // the library, the choices and the controllers: looked at when something changed, and on every tick
        if ctl.dirty.swap(false, Ordering::SeqCst) || first || last_sync.elapsed() >= TICK {
            first = false;
            last_sync = now;
            let (config, name) = host.resync();
            let txt = txt_records(config, server.is_paired(), &identity.device_id, &identity.setup_id);
            let key = (name.clone(), format!("{txt:?}"));
            if force || published.as_ref() != Some(&key) {
                let refs: Vec<(&str, &str)> = txt.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
                if let Err(e) = advert.publish(&name, &identity.device_id, port, &refs, force) { result = Err(("mdns".into(), e)); break }
                published = Some(key);
                force = false;
            }
        }

        // switches whose state changed: told to the controllers that watch them
        let keys = LOGIC.lock().map(|mut l| l.due(now)).unwrap_or_default();
        for k in keys {
            let acc = host.model.read().ok().and_then(|m| m.accs.iter().find(|a| a.key == k).cloned());
            if let Some(a) = acc { server.notify(a.aid, 9, json!(host.on(&k))) }
        }

        let until_due = LOGIC.lock().ok().and_then(|l| l.next_due()).map(|t| t.saturating_duration_since(Instant::now()).max(Duration::from_millis(20)));
        ctl.wait(until_due.map(|d| d.min(TICK)).unwrap_or(TICK));

        // a long gap means the PC was asleep; another address means another network: announce again
        let gap = SystemTime::now().duration_since(last_tick).unwrap_or_default();
        if gap > TICK * 3 { eprintln!("homekit: back from sleep, announcing again"); force = true; last_sync = now - TICK }
        let ip = local_ip();
        if ip != last_ip { eprintln!("homekit: the network changed, announcing again"); force = true; last_ip = ip; last_sync = now - TICK }
        last_tick = SystemTime::now();
    }

    // withdraw the advert, close the port and every connection
    advert.stop();
    server.close_all();
    // one last connection wakes accept(); waiting for the thread frees the port before the next run binds it
    over.store(true, Ordering::SeqCst);
    let woke = std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(500)).is_ok();
    if let Some(t) = accept.filter(|_| woke) { let _ = t.join(); }
    if let Ok(mut a) = ACTIVE.lock() { if a.as_ref().map(|x| Arc::ptr_eq(&x.server, &server)).unwrap_or(false) { *a = None } }
    result
}

// ---------------------------------------------------------------- commands of the settings page

#[derive(Serialize)]
pub struct HkController {
    id: String,
    admin: bool,
}

#[derive(Serialize)]
pub struct HkState {
    enabled: bool,
    consent: bool,
    status: String,
    error: String,
    detail: String,
    name: String,
    port: u16,
    paired: bool,
    controllers: Vec<HkController>,
    selected: Vec<String>,
    auto_new: bool,
    launcher: bool,
    report_running: bool,
    off_closes: bool,
    exposed: usize,
    limit: usize,
    truncated: bool,
    /// how far a controller got since the bridge started: none, connected, pairing, wrong_code, paired, signed_in
    reach: String,
    /// commands that open the firewall for the bridge; empty when that is not likely the problem
    firewall: Vec<String>,
}

fn state_of(app: &AppHandle) -> HkState {
    let (status, error, detail, port) = STATUS.lock().map(|s| (s.state, s.error.clone(), s.detail.clone(), s.port)).unwrap_or(("off", String::new(), String::new(), 0));
    let active = ACTIVE.lock().ok().and_then(|a| a.clone());
    let (pairings, exposed, truncated) = match &active {
        Some(a) => {
            let (n, cut) = a.host.model.read().map(|m| (m.accs.len(), m.truncated)).unwrap_or((0, false));
            (a.server.pairings(), n, cut)
        }
        None => {
            let p = app.path().app_data_dir().ok().map(|d| { let _g = FILES.lock().unwrap_or_else(|e| e.into_inner()); load_or_create(&d).pairings() }).unwrap_or_default();
            (p, 0, false)
        }
    };
    let reach = active.as_ref().map(|a| a.server.reach()).unwrap_or(hap::Reach::Nothing);
    // only while nothing has ever arrived: a paired or connected device shows the way is open
    let firewall = if status == "running" && pairings.is_empty() && reach == hap::Reach::Nothing { firewall_hint(port) } else { Vec::new() };
    HkState {
        reach: reach.name().into(),
        firewall,
        enabled: setting(app, "homekit").as_deref() == Some("on"),
        consent: flag(app, "homekit_consent", false),
        status: status.into(), error, detail, port,
        name: bridge_name(app),
        paired: !pairings.is_empty(),
        controllers: pairings.into_iter().map(|p| HkController { id: p.id, admin: p.admin }).collect(),
        selected: id_list(app, "homekit_games"),
        auto_new: flag(app, "homekit_auto_new", false),
        launcher: flag(app, "homekit_launcher", true),
        report_running: flag(app, "homekit_running", true),
        off_closes: flag(app, "homekit_off_closes", false),
        exposed, limit: MAX_BRIDGED, truncated,
    }
}

#[tauri::command(async)]
pub fn homekit_state(h: AppHandle) -> HkState { state_of(&h) }

/// On needs the person's yes: `consent` is true once they read the text and agreed.
#[tauri::command(async)]
pub fn homekit_set_enabled(h: AppHandle, on: bool, consent: bool) -> Result<HkState, String> {
    if on {
        if !consent && !flag(&h, "homekit_consent", false) { return Err("consent".into()) }
        set_setting(&h, "homekit_consent", "true")?;
        set_setting(&h, "homekit", "on")?;
        start(h.clone());
    } else {
        set_setting(&h, "homekit", "off")?;
        stop();
    }
    Ok(state_of(&h))
}

/// One choice: name, auto_new, launcher, report_running, off_closes.
#[tauri::command(async)]
pub fn homekit_set(h: AppHandle, key: String, value: String) -> Result<HkState, String> {
    let (store_key, v) = match key.as_str() {
        "name" => ("homekit_name", clean_name(&value)),
        "auto_new" => ("homekit_auto_new", (value == "true").to_string()),
        "launcher" => ("homekit_launcher", (value == "true").to_string()),
        "report_running" => ("homekit_running", (value == "true").to_string()),
        "off_closes" => ("homekit_off_closes", (value == "true").to_string()),
        _ => return Err("unknown setting".into()),
    };
    set_setting(&h, store_key, &v)?;
    // games that exist now are not "new" later
    if key == "auto_new" && v == "true" {
        let mut known: HashSet<String> = id_list(&h, "homekit_known").into_iter().collect();
        known.extend(installed(&h).into_iter().map(|g| g.0));
        let mut k: Vec<String> = known.into_iter().collect();
        k.sort();
        set_setting(&h, "homekit_known", &serde_json::to_string(&k).map_err(err)?)?;
    }
    mark_dirty();
    Ok(state_of(&h))
}

/// The games to show in the Home app.
#[tauri::command(async)]
pub fn homekit_set_games(h: AppHandle, ids: Vec<String>) -> Result<HkState, String> {
    let mut seen = HashSet::new();
    let ids: Vec<String> = ids.into_iter().filter(|i| seen.insert(i.clone())).collect();
    set_setting(&h, "homekit_games", &serde_json::to_string(&ids).map_err(err)?)?;
    let mut known: HashSet<String> = id_list(&h, "homekit_known").into_iter().collect();
    known.extend(installed(&h).into_iter().map(|g| g.0));
    let mut k: Vec<String> = known.into_iter().collect();
    k.sort();
    set_setting(&h, "homekit_known", &serde_json::to_string(&k).map_err(err)?)?;
    mark_dirty();
    Ok(state_of(&h))
}

#[derive(Serialize)]
pub struct HkPairing {
    code: String,
    uri: String,
    qr: String,
    setup_id: String,
}

/// The setup code and its QR code, only when asked for.
#[tauri::command(async)]
pub fn homekit_pairing(h: AppHandle) -> Result<HkPairing, String> {
    let dir = h.path().app_data_dir().map_err(err)?;
    let s = { let _g = FILES.lock().unwrap_or_else(|e| e.into_inner()); load_or_create(&dir) };
    let uri = hap::setup_uri(&s.setup_code, CATEGORY_BRIDGE, &s.setup_id);
    Ok(HkPairing { qr: crate::phone::qr_svg_h(&uri), code: s.setup_code, uri, setup_id: s.setup_id })
}

/// Forgets one controller, or all of them (`id` empty). The bridge can be paired again with the same code.
#[tauri::command(async)]
pub fn homekit_unpair(h: AppHandle, id: Option<String>) -> Result<HkState, String> {
    let active = ACTIVE.lock().map_err(err)?.clone();
    match (&active, id.as_deref().filter(|i| !i.is_empty())) {
        (Some(a), Some(i)) => a.server.remove_pairing(i),
        (Some(a), None) => a.server.remove_all_pairings(),
        (None, i) => {
            let dir = h.path().app_data_dir().map_err(err)?;
            update(&dir, |s| {
                let mut list = s.pairings();
                match i { Some(i) => list.retain(|p| p.id != i), None => list.clear() }
                if !list.iter().any(|p| p.admin) { list.clear() }
                s.set_pairings(&list);
            });
        }
    }
    mark_dirty();
    Ok(state_of(&h))
}

/// New keys, a new code, no controllers: the Home app sees a new bridge. The page asks the person to confirm first.
#[tauri::command(async)]
pub fn homekit_regenerate(h: AppHandle) -> Result<HkState, String> {
    let dir = h.path().app_data_dir().map_err(err)?;
    update(&dir, |s| s.regenerate());
    // a running bridge starts again with the new keys (its connections are closed)
    if let Some(c) = CTL.lock().map_err(err)?.clone() { c.restart.store(true, Ordering::SeqCst); c.wake(); }
    Ok(state_of(&h))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(s: u64) -> Instant { Instant::now() + Duration::from_secs(s) }

    #[test]
    fn a_damaged_key_file_is_set_aside_before_a_new_identity_is_made() {
        let t = tempfile::tempdir().unwrap();
        let file = t.path().join("homekit.json");
        std::fs::write(&file, b"{ \"truncated").unwrap();
        let (s, writable) = load_state(t.path());
        assert!(writable && s.identity().is_some());
        let bad: Vec<_> = std::fs::read_dir(t.path()).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("homekit.json.bad-")).collect();
        assert_eq!(bad.len(), 1);
        assert_eq!(std::fs::read(bad[0].path()).unwrap(), b"{ \"truncated");
        // the new identity is on disk and is read back the same
        assert_eq!(load_state(t.path()).0.device_id, s.device_id);
        // a missing file simply gets an identity, nothing is set aside
        let t2 = tempfile::tempdir().unwrap();
        assert!(load_state(t2.path()).1);
        assert_eq!(std::fs::read_dir(t2.path()).unwrap().count(), 1);
    }

    #[test]
    fn a_key_file_that_can_not_be_read_does_not_make_a_new_identity() {
        let t = tempfile::tempdir().unwrap();
        // a folder in the place of the file: reading it fails, but it is not "not found"
        std::fs::create_dir(t.path().join("homekit.json")).unwrap();
        let (_, writable) = load_state(t.path());
        assert!(!writable);
        assert!(t.path().join("homekit.json").is_dir());
        assert_eq!(std::fs::read_dir(t.path()).unwrap().count(), 1);
        // update() keeps its hands off the file as well
        update(t.path(), |s| s.config = s.config.wrapping_add(1));
        assert!(t.path().join("homekit.json").is_dir());
    }

    #[test]
    fn a_running_or_pending_game_is_never_started_twice() {
        let mut l = Logic::default();
        let t = Instant::now();
        assert_eq!(l.write("steam:1", true, t, false, false), Act::Launch);
        assert!(l.value("steam:1", false), "on at once, while the start is under way");
        assert_eq!(l.write("steam:1", true, t, false, false), Act::Nothing, "a second On while it starts");
        l.set_running(["steam:1".to_string()].into());
        assert!(l.pending.is_empty());
        assert_eq!(l.write("steam:1", true, t, false, false), Act::Nothing, "already running: stays on");
        assert!(l.value("steam:1", false));
    }

    #[test]
    fn a_refused_start_puts_the_switch_back_to_off_and_is_sent() {
        let mut l = Logic::default();
        assert_eq!(l.write("gog:2", true, Instant::now(), false, false), Act::Launch);
        l.refused("gog:2");
        assert!(!l.value("gog:2", false));
        assert_eq!(l.due(Instant::now()), vec!["gog:2".to_string()]);
        // and it can be tried again
        assert_eq!(l.write("gog:2", true, Instant::now(), false, false), Act::Launch);
    }

    #[test]
    fn a_start_that_never_shows_up_times_out_to_off() {
        let mut l = Logic::default();
        l.write("g", true, Instant::now(), false, false);
        assert!(l.due(Instant::now()).is_empty());
        assert!(l.next_due().is_some());
        assert_eq!(l.due(at(91)), vec!["g".to_string()]);
        assert!(!l.value("g", false));
        assert!(l.next_due().is_none());
    }

    #[test]
    fn off_does_nothing_to_a_game_unless_the_graceful_close_is_allowed() {
        let mut l = Logic::default();
        l.set_running(["g".to_string()].into());
        assert_eq!(l.write("g", false, Instant::now(), false, false), Act::Nothing);
        assert!(l.value("g", false), "the switch keeps showing the real state");
        assert_eq!(l.write("g", false, Instant::now(), false, true), Act::Close);
        // not running: nothing to close
        l.set_running(HashSet::new());
        assert_eq!(l.write("g", false, Instant::now(), false, true), Act::Nothing);
    }

    #[test]
    fn changes_of_the_running_set_are_queued_once_for_the_events() {
        let mut l = Logic::default();
        assert!(!l.set_running(HashSet::new()));
        assert!(l.set_running(["a".to_string(), "b".to_string()].into()));
        assert!(!l.set_running(["a".to_string(), "b".to_string()].into()));
        assert!(l.set_running(["b".to_string()].into()));
        assert_eq!(l.due(Instant::now()), vec!["a".to_string(), "b".to_string()]);
        assert!(!l.has_work());
        assert!(l.due(Instant::now()).is_empty());
    }

    #[test]
    fn the_launcher_switch_and_the_momentary_mode_only_blink() {
        let mut l = Logic::default();
        let t = Instant::now();
        assert_eq!(l.write(LAUNCHER, true, t, false, false), Act::Launch);
        assert!(l.value(LAUNCHER, false));
        assert_eq!(l.write(LAUNCHER, false, t, false, false), Act::Nothing);
        assert_eq!(l.due(at(3)), vec![LAUNCHER.to_string()]);
        assert!(!l.value(LAUNCHER, false));
        // a game switch that does not report the running state: starts, shows On for a moment, goes back to off
        assert_eq!(l.write("g", true, t, true, false), Act::Launch);
        assert!(l.value("g", true));
        l.set_running(["g".to_string()].into());
        assert!(l.value("g", true));
        assert_eq!(l.due(at(3)), vec!["g".to_string()]);
        assert!(!l.value("g", true), "it does not follow the running state");
        // an On while it runs does not start it again, and still blinks
        assert_eq!(l.write("g", true, t, true, false), Act::Nothing);
        assert!(l.value("g", true));
    }

    #[test]
    fn accessory_ids_stay_the_same_and_are_never_used_twice() {
        let mut a = Aids::default();
        let launcher = a.id_for(LAUNCHER);
        let (x, y) = (a.id_for("steam:620"), a.id_for("steam:730"));
        assert_eq!((launcher, x, y), (2, 3, 4));
        assert_eq!(a.id_for("steam:620"), 3);
        // a saved list comes back the same, and a game that left keeps its number reserved
        let mut b: Aids = serde_json::from_str(&serde_json::to_string(&a).unwrap()).unwrap();
        assert_eq!(b, a);
        assert_eq!(b.id_for("steam:730"), 4);
        assert_eq!(b.id_for("gog:1"), 5);
    }

    fn lib(n: usize) -> Vec<(String, String)> { (0..n).map(|i| (format!("g:{i}"), format!("Game {i:03}"))).collect() }

    #[test]
    fn the_plan_keeps_the_choice_in_library_order_and_the_limit_of_homekit() {
        let mut aids = Aids::default();
        let games = lib(200);
        let selected: Vec<String> = games.iter().map(|g| g.0.clone()).rev().collect();
        let (accs, cut) = plan(&games, &selected, true, &mut aids);
        assert!(cut);
        assert_eq!(accs.len(), MAX_BRIDGED);
        assert_eq!(accs[0].key, LAUNCHER);
        assert_eq!(accs[1].name, "Game 000");
        let ids: HashSet<u64> = accs.iter().map(|a| a.aid).collect();
        assert_eq!(ids.len(), accs.len());
        // without the launcher one more game fits; an unselected or missing game is left out
        let (accs, cut) = plan(&games, &selected[..3], false, &mut Aids::default());
        assert!(!cut);
        assert_eq!(accs.len(), 3);
        let (accs, _) = plan(&lib(2), &["g:1".into(), "gone".into()], false, &mut Aids::default());
        assert_eq!(accs.len(), 1);
    }

    #[test]
    fn the_layout_hash_changes_with_the_set_and_the_names_only() {
        let mut aids = Aids::default();
        let games = lib(3);
        let (a, _) = plan(&games, &["g:0".into(), "g:1".into()], true, &mut aids);
        let h = layout_hash("Obsydyn", &a);
        assert_eq!(h, layout_hash("Obsydyn", &a));
        assert_ne!(h, layout_hash("Den", &a));
        let (b, _) = plan(&games, &["g:0".into()], true, &mut aids);
        assert_ne!(h, layout_hash("Obsydyn", &b));
        let mut renamed = a.clone();
        renamed[1].name = "Other".into();
        assert_ne!(h, layout_hash("Obsydyn", &renamed));
    }

    #[test]
    fn names_are_cleaned_for_homekit() {
        assert_eq!(clean_name("  Half   Life\t2 "), "Half Life 2");
        assert_eq!(clean_name("\u{7}\u{0}"), "Game");
        assert_eq!(clean_name(&"x".repeat(100)).chars().count(), 64);
        assert_eq!(clean_name("Baldur's Gate: 3"), "Baldur's Gate: 3");
    }

    #[test]
    fn the_accessory_tree_has_a_bridge_and_a_switch_per_game() {
        let mut aids = Aids::default();
        let (accs, _) = plan(&lib(2), &["g:0".into(), "g:1".into()], true, &mut aids);
        let v = accessories_json("Obsydyn", "AA:BB:CC:DD:EE:FF", &accs, &|k| k == "g:1");
        let list = v.as_array().unwrap();
        assert_eq!(list.len(), 4);
        assert_eq!(list[0]["aid"], 1);
        assert_eq!(list[0]["services"][1]["type"], "A2");
        let sw = &list[3]["services"][1];
        assert_eq!(sw["type"], "49");
        assert_eq!(sw["characteristics"][0]["iid"], 9);
        assert_eq!(sw["characteristics"][0]["value"], true);
        assert_eq!(list[2]["services"][1]["characteristics"][0]["value"], false);
        assert_eq!(sw["characteristics"][0]["perms"], json!(["pr", "pw", "ev"]));
        // every instance ID is unique inside its accessory
        for a in list {
            let mut ids = HashSet::new();
            for s in a["services"].as_array().unwrap() {
                assert!(ids.insert(s["iid"].as_u64().unwrap()));
                for c in s["characteristics"].as_array().unwrap() { assert!(ids.insert(c["iid"].as_u64().unwrap())) }
            }
        }
    }

    #[test]
    fn the_saved_keys_come_back_and_are_private() {
        let dir = tempfile::tempdir().unwrap();
        let a = update(dir.path(), |s| s.clone());
        let b = update(dir.path(), |s| s.clone());
        assert_eq!(a.device_id, b.device_id);
        assert_eq!(a.ltsk, b.ltsk);
        assert!(a.identity().is_some());
        update(dir.path(), |s| s.set_pairings(&[Pairing { id: "x".into(), ltpk: [3; 32], admin: true }]));
        assert_eq!(update(dir.path(), |s| s.pairings()), vec![Pairing { id: "x".into(), ltpk: [3; 32], admin: true }]);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.path().join("homekit.json")).unwrap().permissions().mode();
            assert_eq!(mode & 0o077, 0, "no access for the group or others");
        }
        // regenerating: new keys and code, no controllers, a higher config number
        let old = update(dir.path(), |s| s.clone());
        update(dir.path(), |s| s.regenerate());
        let new = update(dir.path(), |s| s.clone());
        assert_ne!(old.ltsk, new.ltsk);
        assert_ne!(old.device_id, new.device_id);
        assert!(new.pairings.is_empty());
        assert_eq!(new.config, old.config + 1);
        // a damaged file is replaced by fresh keys instead of failing
        std::fs::write(dir.path().join("homekit.json"), b"{ not json").unwrap();
        assert!(update(dir.path(), |s| s.identity()).is_some());
    }

    #[test]
    fn the_accessory_ids_are_saved_between_runs() {
        let dir = tempfile::tempdir().unwrap();
        let first = aids_update(dir.path(), |a| (a.id_for("steam:1"), a.id_for("steam:2")));
        let again = aids_update(dir.path(), |a| (a.id_for("steam:2"), a.id_for("steam:1"), a.id_for("steam:3")));
        assert_eq!((again.1, again.0), first);
        assert_eq!(again.2, first.1 + 1);
    }

    #[test]
    fn names_the_home_app_would_refuse_are_made_acceptable() {
        assert_eq!(clean_name("Sid Meier's Civilization\u{ae} VI"), "Sid Meier's Civilization VI");
        assert_eq!(clean_name("- Portal -"), "Portal");
        assert_eq!(clean_name("Game (2020)"), "Game 2020");
        assert_eq!(clean_name("Game (Demo) 2"), "Game (Demo) 2");
        assert_eq!(clean_name("Skater 1 + 2"), "Skater 1 & 2");
        assert_eq!(clean_name("\u{1f3ae}"), "Game");
    }

    #[test]
    fn the_advert_has_the_records_of_hap_and_a_name_that_fits_one_label() {
        let t = txt_records(3, false, "AA:BB:CC:DD:EE:FF", "HSPN");
        let get = |k: &str| t.iter().find(|r| r.0 == k).map(|r| r.1.as_str());
        assert_eq!((get("c#"), get("ff"), get("pv"), get("s#"), get("sf"), get("ci")), (Some("3"), Some("0"), Some("1.1"), Some("1"), Some("1"), Some("2")));
        assert_eq!((get("id"), get("sh")), (Some("AA:BB:CC:DD:EE:FF"), Some("twMu8Q==")));
        assert_eq!(txt_records(3, true, "x", "y").iter().find(|r| r.0 == "sf").unwrap().1, "0");
        assert_eq!(instance_name("Dr. Den"), "Dr Den");
        let long = instance_name(&"\u{e4}".repeat(64));
        assert!(long.len() <= 63 && long.chars().count() == 31);
    }

    #[test]
    fn virtual_interfaces_are_not_announced_on() {
        for n in ["docker0", "br-1a2b", "veth12", "virbr0", "podman0", "waydroid0", "tailscale0", "vmnet8"] { assert!(virtual_interface(n), "{n}") }
        for n in ["enp5s0", "eth0", "wlan0", "wlp3s0", "br0", "Ethernet", "Wi-Fi", "lo"] { assert!(!virtual_interface(n), "{n}") }
    }

    #[test]
    fn a_busy_port_moves_to_the_next_candidate() {
        let (_held, port) = bind_first([0].into_iter()).unwrap();
        let (_l, other) = bind_first([port, 0].into_iter()).unwrap();
        assert_ne!(port, other);
        assert_eq!(bind_first([port].into_iter()).unwrap_err().0, "port_busy");
    }

    #[test]
    fn firewall_commands_are_only_shown_when_something_is_closed() {
        assert!(firewall_advice("", 47811).is_empty());
        // Fedora Workstation: the high ports and mDNS are open
        assert!(firewall_advice("firewalld\nports=1025-65535/udp 1025-65535/tcp\nmdns=0\n", 47811).is_empty());
        assert_eq!(firewall_advice("firewalld\nports=\nmdns=1\n", 47811), ["sudo firewall-cmd --permanent --add-port=47811/tcp", "sudo firewall-cmd --permanent --add-service=mdns", "sudo firewall-cmd --reload"]);
        assert_eq!(firewall_advice("firewalld\nports=47811/tcp\nmdns=1\n", 47811), ["sudo firewall-cmd --permanent --add-service=mdns", "sudo firewall-cmd --reload"]);
        // it could not be asked
        assert_eq!(firewall_advice("firewalld\n", 47812).len(), 3);
        assert_eq!(firewall_advice("ufw\n", 47811), ["sudo ufw allow 47811/tcp", "sudo ufw allow 5353/udp"]);
    }
}
