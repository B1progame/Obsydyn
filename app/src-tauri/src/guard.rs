//! The way back after a bad update. For fifteen minutes after an update a small guard watches the new
//! version: if the window stops answering for over 30 seconds twice, or the app crashes while starting three
//! times, Obsydyn goes back to the version before, silently, and says so. Settings and games stay as they are;
//! when the newer version changed the database, the copy taken just before the update comes back (the
//! newer database is kept next to it as `obsydyn.db.newer`).
//!
//! * `before_update` (called when an installer is started): keeps a copy of the database and notes the update.
//! * `early` (first thing at every start): sees the update arrive, counts starts that never became stable,
//!   and goes back by itself when a start keeps failing.
//! * `--guard <pid>` (a copy of the program, so the installer may replace the real one): watches the heartbeat
//!   file the main thread writes (hangdiag.rs) and goes back when it stays silent.
//!
//! The decisions are plain functions of a small state file, so they are tested without any process.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// How long after an update the new version is watched (seconds).
pub const WATCH_SECS: i64 = 15 * 60;
/// A silent main thread counts as a hang after this many seconds.
pub const HANG_SECS: i64 = 30;
pub const HANGS_TO_REVERT: usize = 2;
pub const CRASHES_TO_REVERT: u32 = 3;
/// A start that ran this long (seconds) is not a start that failed.
pub const STABLE_SECS: i64 = 60;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Pending {
    pub from: String,
    pub to: String,
    pub backup: Option<String>,
    pub fingerprint: String,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Notice {
    /// "reverted"
    pub kind: String,
    /// the version Obsydyn is on now
    pub version: String,
    /// the version it left
    pub other: String,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct State {
    /// the version before the last update
    pub previous: String,
    /// when the last update arrived (Unix seconds), 0 when nothing is watched
    pub updated_at: i64,
    /// the database as it was before that update, and its layout
    pub backup: Option<String>,
    pub fingerprint: String,
    pub pending: Option<Pending>,
    /// when hangs were seen (Unix seconds)
    pub hangs: Vec<i64>,
    pub crashes: u32,
    /// when the running start began; 0 once it ended cleanly or ran long enough
    pub running_since: i64,
    /// versions that stopped responding: the updater leaves them out
    pub bad: Vec<String>,
    pub notice: Option<Notice>,
}

#[derive(Debug, PartialEq, Clone)]
pub enum Decision { Stay, Revert(Why) }
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Why { Hangs, Crashes }

// ---------------------------------------------------------------- decisions

pub fn watching(st: &State, now: i64) -> bool { st.updated_at > 0 && !st.previous.is_empty() && now - st.updated_at <= WATCH_SECS }

/// A start begins. A start that began before and never became stable counts as a crash.
pub fn note_start(st: &mut State, now: i64) {
    if st.running_since > 0 { st.crashes += 1 } else { st.crashes = 0 }
    st.running_since = now;
}

/// The start ran long enough, or the app was closed by the person.
pub fn note_stable(st: &mut State) { st.running_since = 0; st.crashes = 0 }

/// The silent main thread of this running version was seen.
pub fn note_hang(st: &mut State, now: i64) {
    let from = st.updated_at;
    st.hangs.retain(|h| *h >= from);
    st.hangs.push(now);
}

pub fn decide(st: &State, version: &str, now: i64) -> Decision {
    if !watching(st, now) || st.previous == version { return Decision::Stay }
    let hangs = st.hangs.iter().filter(|h| **h >= st.updated_at).count();
    if hangs >= HANGS_TO_REVERT { return Decision::Revert(Why::Hangs) }
    if st.crashes >= CRASHES_TO_REVERT { return Decision::Revert(Why::Crashes) }
    Decision::Stay
}

/// The first start of a version that an update was started for. Returns whether an update arrived.
pub fn update_arrived(st: &mut State, version: &str, now: i64) -> bool {
    match st.pending.clone() {
        Some(p) if p.to == version => {
            st.previous = p.from;
            st.updated_at = now;
            st.backup = p.backup;
            st.fingerprint = p.fingerprint;
            st.hangs.clear();
            st.crashes = 0;
            st.pending = None;
            true
        }
        // the installer did not run: nothing is watched for it
        Some(p) if p.from == version => { st.pending = None; false }
        _ => false,
    }
}

pub fn mark_bad(st: &mut State, version: &str) { if !version.is_empty() && !st.bad.iter().any(|b| b == version) { st.bad.push(version.to_string()) } }

/// The copy of the database comes back only when the newer version changed the database layout.
pub fn needs_restore(backup_exists: bool, backup_layout: &str, layout_now: &str) -> bool {
    backup_exists && !backup_layout.is_empty() && backup_layout != layout_now
}

/// Tells a guard whether a silent main thread is a new hang: once per silence.
#[derive(Default)]
pub struct HangWatch { in_hang: bool }
impl HangWatch {
    pub fn step(&mut self, silent_secs: i64) -> bool {
        if silent_secs > HANG_SECS && !self.in_hang { self.in_hang = true; return true }
        if silent_secs < 6 { self.in_hang = false }
        false
    }
}

// ---------------------------------------------------------------- the words

/// The calm notice, in the person's language (`lang`: de, es, fr, it, pl, pt, anything else English).
pub fn revert_text(lang: &str, back_to: &str, from: &str) -> String {
    let t = match lang {
        "de" => "Obsydyn ist zu {0} zurückgekehrt, weil {1} nicht mehr reagiert hat. Eine korrigierte Version wird von selbst installiert, sobald es sie gibt.",
        "es" => "Obsydyn volvió a la versión {0} porque {1} dejó de responder. Una versión corregida se instalará sola cuando esté disponible.",
        "fr" => "Obsydyn est revenu à la version {0} parce que {1} ne répondait plus. Une version corrigée s'installera toute seule dès qu'elle sera disponible.",
        "it" => "Obsydyn è tornato alla versione {0} perché {1} ha smesso di rispondere. Una versione corretta si installerà da sola quando sarà disponibile.",
        "pl" => "Obsydyn wrócił do wersji {0}, ponieważ {1} przestała odpowiadać. Poprawiona wersja zainstaluje się sama, gdy będzie dostępna.",
        "pt-BR" => "O Obsydyn voltou para a versão {0} porque a {1} parou de responder. Uma versão corrigida será instalada sozinha quando estiver disponível.",
        "nl" => "Obsydyn is teruggegaan naar {0} omdat {1} niet meer reageerde. Een verbeterde versie wordt vanzelf geïnstalleerd zodra die er is.",
        "tr" => "{1} yanıt vermediği için Obsydyn {0} sürümüne döndü. Düzeltilmiş bir sürüm çıktığında kendiliğinden yüklenecek.",
        "pt" => "O Obsydyn voltou para a versão {0} porque a {1} deixou de responder. Uma versão corrigida será instalada sozinha quando estiver disponível.",
        _ => "Obsydyn went back to {0} because {1} stopped responding. A fixed version installs by itself when it is out.",
    };
    t.replace("{0}", back_to).replace("{1}", from)
}

// ---------------------------------------------------------------- files

pub fn folder() -> Option<PathBuf> {
    let d = crate::update::data_base()?.join("Obsydyn").join("guard");
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}
fn state_path() -> Option<PathBuf> { Some(folder()?.join("state.json")) }

pub fn load() -> State {
    state_path().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
pub fn save(st: &State) {
    let Some(p) = state_path() else { return };
    let tmp = p.with_extension("tmp");
    if std::fs::write(&tmp, serde_json::to_string(st).unwrap_or_default()).is_ok() { let _ = std::fs::rename(&tmp, &p); }
}

pub fn now() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0) }

/// The versions the updater must leave out.
pub fn bad_versions() -> Vec<String> { load().bad }

fn db_path() -> Option<PathBuf> { Some(crate::recorder::data_dir()?.join("obsydyn.db")) }

/// The layout of the database: a short hash of its table definitions.
pub fn db_layout(db: &Path) -> String {
    use sha2::{Digest, Sha256};
    let Ok(c) = rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY) else { return String::new() };
    let _ = c.busy_timeout(std::time::Duration::from_millis(1500));
    let sql: String = c.query_row("SELECT group_concat(sql, ';') FROM (SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name)", [], |r| r.get::<_, Option<String>>(0)).ok().flatten().unwrap_or_default();
    let ver: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);
    crate::hapcore::hex(&Sha256::digest(format!("{ver}|{sql}").as_bytes()))[..16].to_string()
}

/// A consistent copy of the database (it may be open and in use).
pub fn db_copy(db: &Path, to: &Path) -> Result<(), String> {
    let _ = std::fs::remove_file(to);
    let c = rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
    let _ = c.busy_timeout(std::time::Duration::from_millis(3000));
    c.execute("VACUUM INTO ?1", [to.to_string_lossy().as_ref()]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Puts `backup` in place of `db`; what is there now stays as `<db>.newer`.
pub fn db_restore(db: &Path, backup: &Path) -> Result<(), String> {
    let newer = PathBuf::from(format!("{}.newer", db.display()));
    let _ = std::fs::remove_file(&newer);
    if db.is_file() { std::fs::rename(db, &newer).map_err(|e| e.to_string())?; }
    for ext in ["-wal", "-shm"] { let _ = std::fs::remove_file(PathBuf::from(format!("{}{ext}", db.display()))); }
    std::fs::copy(backup, db).map_err(|e| e.to_string())?;
    Ok(())
}

/// Before the first start of another app version opens the database, one copy of it is put into `db-copies` in the
/// data folder; the last two are kept. This also covers updates whose old version made no copy itself.
pub fn keep_version_copy(dir: &Path, version: &str) -> Result<(), String> {
    let marker = dir.join("db-version.txt");
    if std::fs::read_to_string(&marker).is_ok_and(|v| v.trim() == version) { return Ok(()) }
    let db = dir.join("obsydyn.db");
    if db.is_file() {
        let copies = dir.join("db-copies");
        std::fs::create_dir_all(&copies).map_err(|e| e.to_string())?;
        let to = copies.join(format!("before-{version}.db"));
        db_copy(&db, &to)?;
        let mut old: Vec<_> = std::fs::read_dir(&copies).map_err(|e| e.to_string())?.flatten().map(|f| f.path())
            .filter(|p| *p != to && p.file_name().is_some_and(|n| { let n = n.to_string_lossy(); n.starts_with("before-") && n.ends_with(".db") }))
            .filter_map(|p| Some((p.metadata().ok()?.modified().ok()?, p))).collect();
        old.sort();
        // the new one and the newest earlier one stay
        old.pop();
        for (_, p) in old { let _ = std::fs::remove_file(p); }
    }
    // written last: a failed copy is tried again at the next start
    std::fs::write(&marker, version).map_err(|e| e.to_string())
}

/// An installer is about to run: the database is copied and the update noted, so a way back exists.
pub fn before_update(file: &Path) {
    let Some(to) = file.file_name().and_then(|n| crate::update::version_in_name(&n.to_string_lossy())) else { return };
    let mut st = load();
    let mut backup = None;
    let mut fingerprint = String::new();
    if let (Some(db), Some(dir)) = (db_path(), folder()) {
        if db.is_file() {
            let b = dir.join("obsydyn.before-update.db");
            if db_copy(&db, &b).is_ok() { fingerprint = db_layout(&b); backup = Some(b.display().to_string()) }
        }
    }
    st.pending = Some(Pending { from: crate::update::VERSION.to_string(), to, backup, fingerprint });
    save(&st);
}

// ---------------------------------------------------------------- the start

/// First thing at every start. Returns true when this start must not go on (it went back instead).
pub fn early() -> bool {
    let n = now();
    let mut st = load();
    let arrived = update_arrived(&mut st, crate::update::VERSION, n);
    note_start(&mut st, n);
    if let Decision::Revert(why) = decide(&st, crate::update::VERSION, n) {
        save(&st);
        return revert(0, why).is_ok();
    }
    save(&st);
    let _ = arrived;
    // a running start becomes stable after a minute; the guard is started while the update is new
    std::thread::Builder::new().name("guard-stable".into()).spawn(|| {
        std::thread::sleep(std::time::Duration::from_secs(STABLE_SECS as u64));
        let mut s = load();
        note_stable(&mut s);
        save(&s);
    }).ok();
    if watching(&st, n) { spawn_guard() }
    false
}

/// The person closed the app: the start was fine.
pub fn clean_exit() { let mut st = load(); note_stable(&mut st); save(&st) }

/// The notice left by a way back, once.
pub fn take_notice() -> Option<Notice> {
    let mut st = load();
    let n = st.notice.take();
    if n.is_some() { save(&st) }
    n
}

fn spawn_guard() {
    let Some(dir) = folder() else { return };
    let Ok(me) = std::env::current_exe() else { return };
    // only one guard watches
    let lock = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join("guard.lock"));
    let Ok(lock) = lock else { return };
    if lock.try_lock().is_err() { return }
    let _ = lock.unlock();
    drop(lock);
    // Windows: a copy of the program, so an installer can replace the real one while the guard still runs
    #[cfg(windows)]
    let exe = {
        let copy = dir.join("obsydyn-guard.exe");
        if std::fs::copy(&me, &copy).is_err() { return }
        copy
    };
    #[cfg(not(windows))]
    let exe = me;
    let mut cmd = std::process::Command::new(exe);
    cmd.arg("--guard").arg(std::process::id().to_string()).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000 | 0x0000_0008); }
    let _ = cmd.spawn();
}

// ---------------------------------------------------------------- the guard process

#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() { return false }
        let mut code = 0u32;
        let ok = GetExitCodeProcess(h, &mut code) != 0 && code == 259;
        CloseHandle(h);
        ok
    }
}
#[cfg(not(windows))]
fn alive(pid: u32) -> bool { Path::new(&format!("/proc/{pid}")).exists() }

fn kill(pid: u32) {
    if pid == 0 { return }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill").args(["/PID", &pid.to_string(), "/F"]).creation_flags(0x0800_0000).status();
    }
    #[cfg(not(windows))]
    let _ = std::process::Command::new("kill").args(["-9", &pid.to_string()]).status();
}

/// `obsydyn --guard <pid>`: watches until the update is no longer new, the app is gone, or it goes back.
pub fn guard_main(args: &[String]) -> i32 {
    let Some(pid) = args.iter().position(|a| a == "--guard").and_then(|i| args.get(i + 1)).and_then(|p| p.parse::<u32>().ok()) else { return 1 };
    let Some(dir) = folder() else { return 1 };
    let Ok(lock) = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join("guard.lock")) else { return 1 };
    if lock.try_lock().is_err() { return 0 }
    let beat = crate::hangdiag::heartbeat_path();
    let mut began = now() * 1000;
    let mut seen = now();
    let mut watch = HangWatch::default();
    loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        if !alive(pid) { break }
        let mut st = load();
        let n = now();
        if !watching(&st, n) { break }
        // a gap in this loop is sleep or a moved clock, not a hang of the app: its beat gets a fresh start
        if n - seen > 10 { began = n * 1000 }
        seen = n;
        // no beat yet counts from the guard's own start: a start that never answers is a hang too
        let last = beat.as_ref().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| t.trim().parse::<i64>().ok()).unwrap_or(0).max(began);
        let silent = (n * 1000 - last) / 1000;
        if watch.step(silent) {
            note_hang(&mut st, n);
            save(&st);
        }
        if let Decision::Revert(why) = decide(&st, &version_of_running(&st), n) {
            let _ = revert(pid, why);
            break;
        }
    }
    let _ = lock.unlock();
    0
}

/// The guard is a copy of the watched version, so its own version is the watched one.
fn version_of_running(_st: &State) -> String { crate::update::VERSION.to_string() }

// ---------------------------------------------------------------- going back

fn language() -> String {
    db_path().and_then(|p| obsydyn_core::store::Store::open_light(&p).ok().flatten()).and_then(|s| s.get_setting(None, "lang").ok().flatten()).unwrap_or_default()
}

/// Goes back to the version before: ends the app, brings the database back when the newer version changed it,
/// installs the older version silently, tells the person. Returns an error when no older installer was found.
pub fn revert(pid: u32, _why: Why) -> Result<(), String> {
    let mut st = load();
    let (back_to, from) = (st.previous.clone(), crate::update::VERSION.to_string());
    if back_to.is_empty() { return Err("no earlier version".into()) }
    // the installer first: when there is none, nothing is touched
    let installer = older_installer(&back_to)?;
    kill(pid);
    crate::recorder::stop_running();
    std::thread::sleep(std::time::Duration::from_millis(800));
    if let (Some(db), Some(b)) = (db_path(), st.backup.clone()) {
        let b = PathBuf::from(b);
        if needs_restore(b.is_file(), &st.fingerprint, &db_layout(&db)) { let _ = db_restore(&db, &b); }
    }
    mark_bad(&mut st, &from);
    st.notice = Some(Notice { kind: "reverted".into(), version: back_to.clone(), other: from.clone() });
    st.previous.clear();
    st.updated_at = 0;
    st.hangs.clear();
    st.crashes = 0;
    st.running_since = 0;
    save(&st);
    #[cfg(windows)]
    crate::update::apply_with(&installer, true, false)?;
    #[cfg(not(windows))]
    crate::update::rollback_apply(&crate::update::Rollback { version: back_to.clone(), source: "kept".into(), file: Some(installer.display().to_string()), url: None })?;
    tell(&revert_text(&language(), &back_to, &from));
    Ok(())
}

/// The installer of `version`: kept on this PC, else the project's own release.
fn older_installer(version: &str) -> Result<PathBuf, String> {
    if !cfg!(windows) {
        // Linux: the AppImage next to the running one was kept at the update
        let cur = std::env::var_os("APPIMAGE").map(PathBuf::from).ok_or("not an AppImage: install the earlier version again with your package tool")?;
        let prev = cur.with_extension("previous");
        return if prev.is_file() { Ok(prev) } else { Err("the earlier AppImage is missing".into()) };
    }
    let dir = crate::update::update_dir()?;
    if let Some(k) = crate::update::kept_installer(version) {
        let to = dir.join(k.file_name().ok_or("bad name")?);
        std::fs::copy(&k, &to).map_err(|e| e.to_string())?;
        return Ok(to);
    }
    let url = crate::update::release_installer_url(version)?;
    crate::update::download(&url, |_| {}).map(|(f, _)| f)
}

fn tell(text: &str) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONINFORMATION, MB_OK};
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        unsafe { MessageBoxW(std::ptr::null_mut(), wide(text).as_ptr(), wide("Obsydyn").as_ptr(), MB_OK | MB_ICONINFORMATION); }
    }
    #[cfg(not(windows))]
    {
        if obsydyn_core::host::command("notify-send").args(["Obsydyn", text]).status().is_err() { eprintln!("{text}") }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_new_version_keeps_one_copy_of_the_database_and_only_the_last_two() {
        let t = tempfile::tempdir().unwrap();
        let (dir, copies) = (t.path(), t.path().join("db-copies"));
        let names = || { let mut v: Vec<String> = std::fs::read_dir(&copies).map(|d| d.flatten().map(|f| f.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default(); v.sort(); v };
        keep_version_copy(dir, "1").unwrap();
        assert!(names().is_empty(), "nothing to copy on a fresh install");
        rusqlite::Connection::open(dir.join("obsydyn.db")).unwrap().execute_batch("CREATE TABLE t(a)").unwrap();
        keep_version_copy(dir, "1").unwrap();
        assert!(names().is_empty(), "not on every start");
        for v in ["2", "2", "3", "4"] {
            std::thread::sleep(std::time::Duration::from_millis(30));
            keep_version_copy(dir, v).unwrap();
        }
        assert_eq!(names(), ["before-3.db", "before-4.db"]);
    }

    use super::*;

    fn watched(prev: &str, at: i64) -> State { State { previous: prev.into(), updated_at: at, ..Default::default() } }

    #[test]
    fn two_hangs_inside_fifteen_minutes_go_back() {
        let mut st = watched("27.1", 1000);
        note_hang(&mut st, 1100);
        assert_eq!(decide(&st, "28", 1100), Decision::Stay);
        note_hang(&mut st, 1400);
        assert_eq!(decide(&st, "28", 1400), Decision::Revert(Why::Hangs));
    }

    #[test]
    fn hangs_after_the_window_or_before_the_update_do_not_count() {
        let mut st = watched("27.1", 1000);
        st.hangs = vec![900, 950];
        assert_eq!(decide(&st, "28", 1010), Decision::Stay);
        let mut late = watched("27.1", 1000);
        note_hang(&mut late, 1000 + WATCH_SECS + 1);
        note_hang(&mut late, 1000 + WATCH_SECS + 5);
        assert_eq!(decide(&late, "28", 1000 + WATCH_SECS + 10), Decision::Stay);
        // exactly at the edge it still counts
        let mut edge = watched("27.1", 1000);
        note_hang(&mut edge, 1500);
        note_hang(&mut edge, 1900);
        assert_eq!(decide(&edge, "28", 1000 + WATCH_SECS), Decision::Revert(Why::Hangs));
    }

    #[test]
    fn three_starts_that_never_became_stable_go_back() {
        let mut st = watched("27.1", 1000);
        note_start(&mut st, 1010);
        note_start(&mut st, 1030);
        note_start(&mut st, 1050);
        assert_eq!(st.crashes, 2);
        assert_eq!(decide(&st, "28", 1050), Decision::Stay);
        note_start(&mut st, 1070);
        assert_eq!(st.crashes, 3);
        assert_eq!(decide(&st, "28", 1070), Decision::Revert(Why::Crashes));
    }

    #[test]
    fn a_stable_start_clears_the_count() {
        let mut st = watched("27.1", 1000);
        note_start(&mut st, 1010);
        note_start(&mut st, 1030);
        note_stable(&mut st);
        note_start(&mut st, 1200);
        assert_eq!(st.crashes, 0);
        assert_eq!(decide(&st, "28", 1200), Decision::Stay);
    }

    #[test]
    fn nothing_goes_back_without_an_earlier_version_or_when_already_there() {
        let mut st = State { updated_at: 1000, hangs: vec![1001, 1002], ..Default::default() };
        assert_eq!(decide(&st, "28", 1010), Decision::Stay);
        st.previous = "28".into();
        assert_eq!(decide(&st, "28", 1010), Decision::Stay);
    }

    #[test]
    fn the_update_is_seen_at_the_first_start_of_the_new_version() {
        let mut st = State { pending: Some(Pending { from: "27.1".into(), to: "28".into(), backup: Some("b.db".into()), fingerprint: "ab".into() }), hangs: vec![5], ..Default::default() };
        assert!(!update_arrived(&mut st.clone(), "27.1", 100));
        let mut same = st.clone();
        update_arrived(&mut same, "27.1", 100);
        assert!(same.pending.is_none() && same.updated_at == 0);
        assert!(update_arrived(&mut st, "28", 2000));
        assert_eq!((st.previous.as_str(), st.updated_at, st.backup.as_deref(), st.fingerprint.as_str()), ("27.1", 2000, Some("b.db"), "ab"));
        assert!(st.pending.is_none() && st.hangs.is_empty());
        assert!(watching(&st, 2000 + WATCH_SECS) && !watching(&st, 2001 + WATCH_SECS));
    }

    #[test]
    fn a_bad_version_is_listed_once() {
        let mut st = State::default();
        mark_bad(&mut st, "28");
        mark_bad(&mut st, "28");
        mark_bad(&mut st, "");
        assert_eq!(st.bad, vec!["28".to_string()]);
    }

    #[test]
    fn the_database_comes_back_only_when_its_layout_changed() {
        assert!(needs_restore(true, "aa", "bb"));
        assert!(!needs_restore(true, "aa", "aa"));
        assert!(!needs_restore(false, "aa", "bb"));
        assert!(!needs_restore(true, "", "bb"));
    }

    #[test]
    fn a_hang_counts_once_per_silence() {
        let mut w = HangWatch::default();
        assert!(!w.step(10));
        assert!(w.step(31));
        assert!(!w.step(40));
        assert!(!w.step(20));
        assert!(!w.step(3));
        assert!(w.step(35));
    }

    #[test]
    fn the_notice_is_calm_and_in_every_language() {
        let en = revert_text("en", "0.2.0-beta.27.1", "0.2.0-beta.28");
        assert_eq!(en, "Obsydyn went back to 0.2.0-beta.27.1 because 0.2.0-beta.28 stopped responding. A fixed version installs by itself when it is out.");
        for l in ["de", "es", "fr", "it", "pl", "pt", "pt-BR", "nl", "tr"] {
            let t = revert_text(l, "A", "B");
            assert_ne!(t, revert_text("en", "A", "B"), "{l}");
            assert!(t.contains('A') && t.contains('B') && !t.contains("{0}"), "{l}");
        }
    }

    #[test]
    fn the_database_copy_and_restore_keep_the_data() {
        let dir = std::env::temp_dir().join(format!("obsydyn_guard_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("obsydyn.db");
        {
            let c = rusqlite::Connection::open(&db).unwrap();
            c.execute_batch("CREATE TABLE plays (id INTEGER, secs INTEGER); INSERT INTO plays VALUES (1, 60);").unwrap();
        }
        let backup = dir.join("before.db");
        db_copy(&db, &backup).unwrap();
        let before = db_layout(&backup);
        assert_eq!(before, db_layout(&db));
        // the newer version migrates the database and the person plays on
        {
            let c = rusqlite::Connection::open(&db).unwrap();
            c.execute_batch("ALTER TABLE plays ADD COLUMN via TEXT; INSERT INTO plays VALUES (2, 90, 'x');").unwrap();
        }
        assert!(needs_restore(true, &before, &db_layout(&db)));
        db_restore(&db, &backup).unwrap();
        let c = rusqlite::Connection::open(&db).unwrap();
        assert_eq!(c.query_row("SELECT count(*) FROM plays", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        // nothing is lost: the newer database is still there
        let n = rusqlite::Connection::open(dir.join("obsydyn.db.newer")).unwrap();
        assert_eq!(n.query_row("SELECT count(*) FROM plays", [], |r| r.get::<_, i64>(0)).unwrap(), 2);
        drop((c, n));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
