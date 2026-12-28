//! "Start without Steam": an installed Steam game's own program, started the way a double click would.
//! Which program, options and folder: Steam's own app info (read only), else the folder itself. Nothing is written into a
//! game or Steam folder, no `steam_appid.txt`, no `SteamAppId` variable: a game that asks for Steam
//! gets Steam, and from then on starts through it (`needssteam:<game>`).

use obsydyn_adapters::steam_meta::{self, LaunchEntry};
use obsydyn_core::{run::LaunchSpec, Game, Source};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

/// What the game's page (or the general setting) asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode { Auto, Without, With }

/// The game's own choice wins; without one the general setting; without that, automatic.
pub fn mode_of(game: &str, general: &str) -> Mode {
    let pick = |v: &str| match v { "auto" => Some(Mode::Auto), "without" => Some(Mode::Without), "with" => Some(Mode::With), _ => None };
    pick(game).or_else(|| pick(general)).unwrap_or(Mode::Auto)
}

/// Automatic: without Steam only when the game was installed by another Steam account than the one
/// Steam would use, and that one has never played it. Anything unknown stays with Steam, which keeps
/// cloud saves and achievements.
pub fn other_account(owner: Option<u64>, who: Option<u64>, played_by_who: bool) -> bool {
    match (owner, who) { (Some(o), Some(w)) => o != w && !played_by_who, _ => false }
}

/// `LastOwner` of an appmanifest, as a 32-bit account id.
pub fn owner_of(manifest: &str) -> Option<u64> {
    let v = crate::steamacc::parse_vdf(manifest);
    crate::steamacc::account_id(v.get("AppState")?.get("LastOwner")?.text()?)
}

/// `<library>/steamapps/common/<game>` → `<library>/steamapps/appmanifest_<id>.acf`
fn manifest_of(install: &Path, appid: &str) -> Option<PathBuf> {
    Some(install.parent()?.parent()?.join(format!("appmanifest_{appid}.acf")))
}

/// A path the developer wrote, inside the game's folder and nowhere else. Upper and lower case do not
/// matter (the entries are written for Windows).
fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = rel.replace('\\', "/");
    if rel.starts_with('/') || rel.contains(':') { return None }
    let mut out = root.to_path_buf();
    for c in Path::new(&rel).components() {
        match c {
            Component::CurDir => {}
            Component::Normal(n) => {
                // the name as it is on disk: running programs report theirs that way
                let want = n.to_string_lossy().to_lowercase();
                let found: Vec<_> = std::fs::read_dir(&out).ok()?.flatten().filter(|e| e.file_name().to_string_lossy().to_lowercase() == want).collect();
                out = found.iter().find(|e| e.file_name() == n).or_else(|| found.first())?.path();
            }
            _ => return None,
        }
    }
    Some(out)
}

fn for_os(e: &LaunchEntry, os: &str) -> bool {
    e.oslist.is_empty() || e.oslist.split(',').any(|o| o.trim().eq_ignore_ascii_case(os))
}

/// Lower is better; None: not the game itself (VR, server, editor, settings, safe mode).
fn rank(kind: &str) -> Option<u32> {
    match kind.to_ascii_lowercase().as_str() { "" | "default" => Some(0), "none" => Some(1), "option1" | "option2" | "option3" => Some(2), _ => None }
}

fn spec_of(install: &Path, e: &LaunchEntry, windows_entry: bool) -> Option<LaunchSpec> {
    if e.executable.contains("://") || e.arguments.contains("steam://") || e.arguments.contains("%command%") { return None }
    let exe = inside(install, &e.executable)?;
    if !exe.is_file() { return None }
    let ext = exe.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
    if windows_entry && ext != "exe" { return None }
    if !windows_entry && ext == "exe" { return None }
    let cwd = inside(install, &e.workingdir).filter(|d| !e.workingdir.is_empty() && d.is_dir()).unwrap_or_else(|| install.to_path_buf());
    Some(LaunchSpec { program: exe, args: obsydyn_adapters::split_args(&e.arguments), cwd: Some(cwd), watch: Some(install.to_path_buf()), ..Default::default() })
}

/// The developer's own start entry for this PC. `windows`: Obsydyn runs on Windows. On Linux a game's
/// own Linux program comes first, else its Windows one (started through umu or Proton by the caller).
/// `option`: the start option chosen on the game's page (its place in the list Steam would show).
pub fn direct_spec(install: &Path, entries: &[LaunchEntry], windows: bool, option: Option<usize>) -> Option<LaunchSpec> {
    let usable: Vec<&LaunchEntry> = entries.iter().filter(|e| e.betakey.is_empty() && e.ownsdlc.is_empty()).collect();
    let oses: &[(&str, bool)] = if windows { &[("windows", true)] } else { &[("linux", false), ("windows", true)] };
    for &(os, win) in oses {
        // a Linux program is one the developer says is for Linux, or an unmarked one that is no .exe
        let list: Vec<&LaunchEntry> = usable.iter().copied().filter(|e| for_os(e, os) && (win || !e.executable.to_lowercase().ends_with(".exe"))).collect();
        if let Some(e) = option.and_then(|i| list.get(i)) { if let Some(s) = spec_of(install, e, win) { return Some(s) } }
        let mut best: Vec<(u32, u32, usize, LaunchSpec)> = list.iter().enumerate()
            .filter_map(|(i, e)| {
                let arch = match e.osarch.as_str() { "64" => 0, "" => 1, "32" => 2, _ => return None };
                Some((rank(&e.kind)?, arch, i, spec_of(install, e, win)?))
            }).collect();
        best.sort_by_key(|b| (b.0, b.1, b.2));
        if let Some(b) = best.into_iter().next() { return Some(b.3) }
    }
    None
}

/// Programs that come along with games and are never the game.
fn helper(stem: &str) -> bool {
    let n = stem.to_lowercase();
    ["unins", "setup", "install", "redist", "dotnet", "dxwebsetup", "crash", "report", "launcher", "updater", "helper", "anticheat", "battleye", "beservice", "prereq", "cefprocess", "webview", "subprocess", "activation", "touchup", "cleanup", "config", "settings", "benchmark", "editor", "dedicated"]
        .iter().any(|w| n.contains(w)) || (n.ends_with("server") && !n.ends_with("observer")) || n.ends_with("_be") || n.ends_with("_eac")
}

fn listing(dir: &Path) -> Vec<(PathBuf, bool)> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((e.path(), e.file_type().ok()?.is_dir()))).collect()
}

/// The files of `dir` with this extension that could be the game.
fn programs(dir: &Path, ext: &str) -> Vec<PathBuf> {
    listing(dir).into_iter().filter(|(p, d)| !d && p.extension().is_some_and(|x| x.eq_ignore_ascii_case(ext))
        && p.file_stem().is_some_and(|s| !helper(&s.to_string_lossy()))).map(|(p, _)| p).collect()
}

/// The only one; else the one at least twice the size of every other; else nothing (ambiguous).
fn clear_one(list: Vec<PathBuf>) -> Option<PathBuf> {
    let mut sized: Vec<(u64, PathBuf)> = list.into_iter().map(|p| (p.metadata().map(|m| m.len()).unwrap_or(0), p)).collect();
    sized.sort_by(|a, b| b.0.cmp(&a.0));
    match sized.as_slice() {
        [] => None,
        [(a, _), (b, _), ..] if *a < b.saturating_mul(2).max(1) => None,
        _ => Some(sized.swap_remove(0).1),
    }
}

/// The game's program as the folder shows it: Unity, Unreal, else the one clear candidate.
fn main_program(install: &Path, ext: &str) -> Option<PathBuf> {
    let has_data = |p: &PathBuf| p.file_stem().is_some_and(|s| install.join(format!("{}_Data", s.to_string_lossy())).is_dir());
    let root = programs(install, ext);
    let unity: Vec<PathBuf> = root.iter().filter(|p| has_data(p)).cloned().collect();
    if !unity.is_empty() { return clear_one(unity) }
    if ext != "exe" { return clear_one(root) }
    let shipping: Vec<PathBuf> = std::iter::once(install.to_path_buf())
        .chain(listing(install).into_iter().filter(|(p, d)| *d && !p.file_name().is_some_and(|n| n.eq_ignore_ascii_case("Engine"))).map(|(p, _)| p))
        .flat_map(|d| programs(&d.join("Binaries").join("Win64"), ext))
        .filter(|p| p.file_name().is_some_and(|n| { let n = n.to_string_lossy().to_lowercase(); n.ends_with("-win64-shipping.exe") || n.ends_with("-wingdk-shipping.exe") }))
        .collect();
    if !shipping.is_empty() { return clear_one(shipping) }
    if !root.is_empty() { return clear_one(root) }
    clear_one(["bin", "bin/x64", "bin/win64", "x64", "Binaries/Win64"].iter().flat_map(|s| programs(&install.join(s), ext)).collect())
}

/// When Steam's entries name no usable program. Not when an entry is a link or wraps another
/// command: then the game is meant to start through something else.
pub fn folder_spec(install: &Path, entries: &[LaunchEntry], windows: bool) -> Option<LaunchSpec> {
    if entries.iter().any(|e| e.executable.contains("://") || e.arguments.contains("steam://") || e.arguments.contains("%command%")) { return None }
    let exe = if windows { main_program(install, "exe") } else { main_program(install, "x86_64").or_else(|| main_program(install, "exe")) }?;
    let cwd = exe.parent().map(Path::to_path_buf);
    Some(LaunchSpec { program: exe, args: Vec::new(), cwd, watch: Some(install.to_path_buf()), ..Default::default() })
}

/// Anti-cheat by the folder's files. Such a game always starts the normal way.
pub fn protected_folder(dir: &Path) -> bool {
    obsydyn_adapters::has_anticheat(dir) || crate::filepatch::anticheat_found(dir).is_some()
        || ["GameGuard", "xigncode", "pb"].iter().any(|n| dir.join(n).is_dir())
}

/// Why a game goes through Steam although the person (or Automatic) wanted it without.
pub const ANTICHEAT: &str = "This game has anti-cheat, so it starts through Steam.";
pub const UNKNOWN: &str = "Obsydyn does not know this game's own program, so it starts through Steam.";
pub const NEEDS: &str = "This game needs Steam, so it starts through Steam.";
pub const DIRECT: &str = "Started without Steam.";
/// A Windows game on Linux without Steam has its own Windows folder.
pub const OWN_PREFIX: &str = "Started without Steam. Saves made through Steam are not visible here.";

/// What is known before the slow part (appinfo), gathered while the app is held.
#[derive(Debug, Clone)]
pub struct Ask {
    pub appid: String,
    pub install: PathBuf,
    pub mode: Mode,
    /// an earlier direct start showed that this game needs Steam
    pub needs_steam: bool,
    /// the chosen start option
    pub option: Option<usize>,
    /// the profile's own Steam account, when "Personal Steam accounts" is on
    pub account: Option<String>,
    /// the database says it has anti-cheat
    pub anticheat: bool,
}

/// None: not an installed Steam game.
pub fn ask(store: &obsydyn_core::store::Store, g: &Game, profile: Option<i64>) -> Option<Ask> {
    if g.source != Source::Steam || !g.installed || g.native_id.as_deref().is_some_and(|i| i.is_empty() || !i.bytes().all(|b| b.is_ascii_digit())) { return None }
    let appid = g.native_id.clone()?;
    let install = g.exe.clone().filter(|d| d.is_dir())?;
    let get = |k: &str| store.get_setting(None, k).ok().flatten().unwrap_or_default();
    let account = profile.filter(|_| get("steam_personal") == "true")
        .and_then(|p| store.get_setting(Some(&obsydyn_core::ProfileId(p)), "steam_user").ok().flatten()).filter(|s| !s.is_empty());
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    Some(Ask {
        mode: mode_of(&get(&format!("steamstart:{}", g.id.0)), &get("steamstart")),
        needs_steam: get(&format!("needssteam:{}", g.id.0)) == "1",
        option: get(&format!("steamopt:{}", g.id.0)).trim().parse().ok(),
        anticheat: crate::buttons::lookup(crate::buttons::db(), &who).and_then(|e| e.anticheat) == Some(true),
        account, appid, install,
    })
}

#[derive(Debug, Clone, PartialEq)]
pub enum Decision {
    Direct(LaunchSpec),
    /// through Steam as usual; a sentence when the person should know why
    Steam(Option<&'static str>),
}

/// Whether Automatic sees a game of another account. Reads which account Steam uses, never a sign-in.
fn others_game(q: &Ask) -> bool {
    use crate::steamacc;
    let owner = manifest_of(&q.install, &q.appid).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| owner_of(&t));
    if owner.is_none() { return false }
    let remembered = steamacc::remembered();
    let id_of = |r: &steamacc::Remembered| steamacc::account_id(&r.steamid);
    let who = q.account.as_ref().and_then(|a| remembered.iter().find(|r| r.account.eq_ignore_ascii_case(a)).and_then(id_of))
        .or_else(|| steamacc::active_user().filter(|u| *u != 0))
        .or_else(|| remembered.first().and_then(id_of));
    let played = who.is_some_and(|w| crate::sources::steam_roots().iter().any(|r| r.join("userdata").join(w.to_string()).join(&q.appid).is_dir()));
    other_account(owner, who, played)
}

/// The decision, given what Steam's files say. `vac`: Valve's anti-cheat.
pub fn decide_with(q: &Ask, entries: &[LaunchEntry], vac: bool, others: bool, windows: bool) -> Decision {
    let wanted = match q.mode { Mode::With => false, Mode::Without => true, Mode::Auto => others && !q.needs_steam };
    if !wanted { return Decision::Steam(None) }
    // the game itself closed and asked for Steam at an earlier start: it would only do so again
    if q.needs_steam { return Decision::Steam(Some(NEEDS)) }
    if q.anticheat || vac || protected_folder(&q.install) { return Decision::Steam(Some(ANTICHEAT)) }
    match direct_spec(&q.install, entries, windows, q.option).or_else(|| folder_spec(&q.install, entries, windows)) { Some(s) => Decision::Direct(s), None => Decision::Steam(Some(UNKNOWN)) }
}

/// Slow (reads appinfo.vdf): never on the interface's thread.
pub fn decide(q: &Ask) -> Decision {
    if q.mode == Mode::With || (q.mode == Mode::Auto && (q.needs_steam || !others_game(q))) { return Decision::Steam(None) }
    let tree = crate::sources::steam_roots().iter().find_map(|r| steam_meta::appinfo_path(r))
        .and_then(|p| q.appid.parse().ok().and_then(|id| steam_meta::read_apps(&p, &[id]).ok()?.into_iter().next()))
        .map(|(_, t)| t);
    let entries = tree.as_ref().map(steam_meta::launch_entries).unwrap_or_default();
    // category 8: "Valve Anti-Cheat enabled"
    let vac = tree.as_ref().and_then(|t| t.get("appinfo").unwrap_or(t).get("common")?.get("category")?.get("category_8")).is_some();
    decide_with(q, &entries, vac, true, cfg!(windows))
}

/// A direct start that is running.
#[derive(Debug, Clone, Copy)]
pub struct Run {
    pub auto: bool,
    pub steam_was_running: bool,
    /// its program ended soon after the start: after how many seconds, and when that was seen
    pub ended: Option<(u64, std::time::Instant)>,
}

static RUNS: Mutex<Option<HashMap<String, Run>>> = Mutex::new(None);

pub fn started(game: &str, run: Run) { if let Ok(mut r) = RUNS.lock() { r.get_or_insert_with(HashMap::new).insert(game.into(), run); } }
pub fn get(game: &str) -> Option<Run> { RUNS.lock().ok()?.as_ref()?.get(game).copied() }
pub fn take(game: &str) -> Option<Run> { RUNS.lock().ok()?.as_mut()?.remove(game) }

/// How long a game that ended soon after a direct start is waited for. A game that asks for Steam closes itself, and
/// Steam (which may have to open and sign in first) starts it again.
pub fn hold_for(steam_was_running: bool, steam_now: bool) -> std::time::Duration {
    std::time::Duration::from_secs(match (steam_was_running, steam_now) { (false, true) => 60, (true, _) => 12, (false, false) => 6 })
}

/// The program of this direct start is gone: whether to wait for Steam to bring it back.
pub fn hold(game: &str, secs: u64, steam_now: impl Fn() -> bool, quit_by_person: bool) -> bool {
    let Ok(mut r) = RUNS.lock() else { return false };
    let Some(d) = r.as_mut().and_then(|m| m.get_mut(game)) else { return false };
    if quit_by_person || (d.ended.is_none() && secs >= 40) { return false }
    let (_, at) = *d.ended.get_or_insert((secs, std::time::Instant::now()));
    at.elapsed() < hold_for(d.steam_was_running, steam_now())
}

/// The game asked for Steam: it ended within 15 seconds (40 when Steam appeared because of it).
pub fn asked_for_steam(secs: u64, steam_appeared: bool, quit_by_person: bool) -> bool {
    !quit_by_person && (secs < 15 || (secs < 40 && steam_appeared))
}

impl Run {
    /// Whether the ended start is repeated through Steam. With "without Steam" chosen for the game only when Steam
    /// had a part in it, so that a game someone closed right away does not come back.
    pub fn again(&self, secs: u64, steam_now: bool, quit_by_person: bool) -> bool {
        let secs = self.ended.map_or(secs, |e| e.0);
        let appeared = steam_now && !self.steam_was_running;
        asked_for_steam(secs, appeared, quit_by_person) && (self.auto || appeared)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(exe: &str, os: &str, arch: &str, kind: &str) -> LaunchEntry {
        LaunchEntry { executable: exe.into(), oslist: os.into(), osarch: arch.into(), kind: kind.into(), ..Default::default() }
    }

    /// `<tmp>/steamapps/common/Game` with a few program files.
    fn game() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("steamapps/common/Game");
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        for f in ["game.exe", "bin/Game64.exe", "server.exe", "game.x86_64"] { std::fs::write(dir.join(f), b"").unwrap(); }
        (t, dir)
    }

    fn ask_for(dir: &Path, mode: Mode) -> Ask {
        Ask { appid: "480".into(), install: dir.into(), mode, needs_steam: false, option: None, account: None, anticheat: false }
    }

    #[test]
    fn the_games_choice_wins_over_the_general_one() {
        assert_eq!(mode_of("", ""), Mode::Auto);
        assert_eq!(mode_of("", "without"), Mode::Without);
        assert_eq!(mode_of("with", "without"), Mode::With);
        assert_eq!(mode_of("auto", "with"), Mode::Auto);
    }

    #[test]
    fn automatic_leaves_steam_only_for_another_accounts_game() {
        assert!(other_account(Some(1), Some(2), false));
        assert!(!other_account(Some(1), Some(1), false));
        assert!(!other_account(Some(1), Some(2), true), "played on this account: it has it too");
        assert!(!other_account(None, Some(2), false) && !other_account(Some(1), None, false));
        assert_eq!(owner_of("\"AppState\"\n{\n\t\"LastOwner\"\t\"76561197960265733\"\n}\n"), Some(5));
        assert_eq!(owner_of("\"AppState\"\n{\n\t\"LastOwner\"\t\"0\"\n}\n"), None);
    }

    #[test]
    fn the_right_program_arguments_and_folder() {
        let (_t, dir) = game();
        let mut main = e("BIN\\game64.exe", "windows", "64", "default");
        main.arguments = "-a \"two words\"".into();
        main.workingdir = "bin".into();
        let list = [e("server.exe", "windows", "", "server"), e("game.exe", "windows", "32", ""), main, e("game.x86_64", "linux", "", "")];
        let w = direct_spec(&dir, &list, true, None).unwrap();
        assert_eq!(w.program, dir.join("bin").join("Game64.exe"));
        assert_eq!(w.args, ["-a", "two words"]);
        assert_eq!(w.cwd, Some(dir.join("bin")));
        assert_eq!(w.watch, Some(dir.clone()));
        assert!(w.env.is_empty(), "no SteamAppId: a game that wants Steam asks for it");
        assert_eq!(direct_spec(&dir, &list, false, None).unwrap().program, dir.join("game.x86_64"), "Linux takes its own program");
        assert_eq!(direct_spec(&dir, &list[..3], false, None).unwrap().program, dir.join("bin").join("Game64.exe"), "else the Windows one, for Proton");
    }

    #[test]
    fn nothing_outside_the_game_and_no_links() {
        let (t, dir) = game();
        std::fs::write(t.path().join("out.exe"), b"").unwrap();
        for bad in ["../../../out.exe", "..\\..\\..\\out.exe", "C:\\Windows\\notepad.exe", "/bin/sh", "steam://run/1", "missing.exe", "bin"] {
            assert!(direct_spec(&dir, &[e(bad, "", "", "")], true, None).is_none(), "{bad}");
        }
    }

    #[test]
    fn anticheat_and_the_persons_choice() {
        let (_t, dir) = game();
        let list = [e("game.exe", "windows", "", "")];
        assert!(matches!(decide_with(&ask_for(&dir, Mode::Without), &list, false, false, true), Decision::Direct(_)));
        assert_eq!(decide_with(&ask_for(&dir, Mode::With), &list, false, true, true), Decision::Steam(None));
        assert_eq!(decide_with(&ask_for(&dir, Mode::Auto), &list, false, false, true), Decision::Steam(None));
        assert!(matches!(decide_with(&ask_for(&dir, Mode::Auto), &list, false, true, true), Decision::Direct(_)));
        let needs = Ask { needs_steam: true, ..ask_for(&dir, Mode::Auto) };
        assert_eq!(decide_with(&needs, &list, false, true, true), Decision::Steam(None));
        assert_eq!(decide_with(&ask_for(&dir, Mode::Without), &list, true, true, true), Decision::Steam(Some(ANTICHEAT)));
        // no entries: the folder's one clear program, and the honest sentence when there is none
        assert!(matches!(decide_with(&ask_for(&dir, Mode::Without), &[], false, true, true), Decision::Direct(s) if s.program == dir.join("game.exe")));
        let empty = tempfile::tempdir().unwrap();
        assert_eq!(decide_with(&ask_for(empty.path(), Mode::Without), &[], false, true, true), Decision::Steam(Some(UNKNOWN)));
        std::fs::create_dir_all(dir.join("EasyAntiCheat")).unwrap();
        assert_eq!(decide_with(&ask_for(&dir, Mode::Without), &list, false, true, true), Decision::Steam(Some(ANTICHEAT)));
    }

    fn folder(files: &[(&str, usize)]) -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        for (f, size) in files {
            let p = t.path().join(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, vec![0u8; *size]).unwrap();
        }
        t
    }

    fn found(t: &tempfile::TempDir, windows: bool) -> Option<PathBuf> {
        folder_spec(t.path(), &[], windows).map(|s| s.program.strip_prefix(t.path()).unwrap().to_path_buf())
    }

    #[test]
    fn the_folder_names_the_program_when_steam_does_not() {
        let unity = folder(&[("hollow.exe", 1), ("UnityCrashHandler64.exe", 9), ("hollow_Data/a", 1)]);
        assert_eq!(found(&unity, true), Some("hollow.exe".into()));
        let unreal = folder(&[("Boot.exe", 1), ("Proj/Binaries/Win64/Proj-Win64-Shipping.exe", 5), ("Engine/Binaries/Win64/Other-Win64-Shipping.exe", 9)]);
        assert_eq!(found(&unreal, true), Some(Path::new("Proj/Binaries/Win64").join("Proj-Win64-Shipping.exe")));
        assert_eq!(found(&folder(&[("big.exe", 100), ("tool.exe", 10), ("unins000.exe", 900), ("vc_redist.x64.exe", 900)]), true), Some("big.exe".into()));
        assert_eq!(found(&folder(&[("bin/x64/game.exe", 5)]), true), Some(Path::new("bin/x64").join("game.exe")));
        assert_eq!(found(&folder(&[("one.exe", 10), ("two.exe", 9)]), true), None);
        assert_eq!(found(&folder(&[("setup.exe", 10), ("GameLauncher.exe", 9)]), true), None);
        let linux = folder(&[("g.x86_64", 1), ("g_Data/a", 1), ("g.exe", 1)]);
        assert_eq!(found(&linux, false), Some("g.x86_64".into()));
        assert_eq!(found(&folder(&[("g.exe", 1)]), false), Some("g.exe".into()));
        let link = [e("link2ea://launchgame/1", "windows", "", "")];
        assert!(folder_spec(unity.path(), &link, true).is_none());
    }

    #[test]
    fn a_game_that_closes_itself_for_steam_is_waited_for() {
        let run = |auto, steam_was_running| Run { auto, steam_was_running, ended: None };
        started("t:hand", run(false, false));
        assert!(hold("t:hand", 3, || false, false), "Steam is not up yet at the moment the game closes");
        assert!(hold("t:hand", 9, || true, false));
        assert_eq!(get("t:hand").unwrap().ended.unwrap().0, 3, "the first time counts");
        assert!(!hold("t:hand", 9, || true, true), "closed by the person");
        started("t:long", run(true, true));
        assert!(!hold("t:long", 90, || true, false), "a real play that ended");
        assert!(!hold("t:none", 3, || true, false), "not a direct start");
        assert!(hold_for(false, true) > hold_for(true, true));
    }

    #[test]
    fn a_chosen_start_without_steam_falls_back_too() {
        let chosen = Run { auto: false, steam_was_running: false, ended: None };
        assert!(Run { ended: Some((4, std::time::Instant::now())), ..chosen }.again(64, true, false), "the waiting does not count as play");
        assert!(chosen.again(4, true, false), "the game closed and Steam opened");
        assert!(!chosen.again(4, false, false), "closed at once, no Steam: not repeated");
        assert!(!chosen.again(4, true, true), "closed by the person");
        assert!(!Run { steam_was_running: true, ..chosen }.again(4, true, false), "Steam was there already: it starts the game itself when the game asks");
        assert!(!chosen.again(60, true, false));
        assert!(Run { auto: true, ..chosen }.again(4, false, false));
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("game.exe"), b"x").unwrap();
        let q = Ask { needs_steam: true, ..ask_for(dir.path(), Mode::Without) };
        assert_eq!(decide_with(&q, &[], false, true, true), Decision::Steam(Some(NEEDS)));
    }

    #[test]
    fn a_game_that_quits_at_once_wants_steam() {
        assert!(asked_for_steam(3, false, false));
        assert!(asked_for_steam(30, true, false));
        assert!(!asked_for_steam(30, false, false));
        assert!(!asked_for_steam(3, false, true), "the person closed it");
    }
}
