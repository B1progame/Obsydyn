//! Steam left open keeps its Steam Input on the PlayStation pad, also in games from elsewhere. Before
//! such a game starts: is that so, and what is to be done. Steam's files are only read. Closing is
//! Steam's own `-shutdown`, never a kill. One step of its own, so another way can take its place.
use std::time::Duration;

#[derive(Default, Clone, Copy, Debug)]
pub struct Facts {
    pub steam_game: bool,
    pub running: bool,
    /// Steam Input takes PlayStation pads
    pub input_on: bool,
    pub game_running: bool,
    /// a download or update is at work
    pub busy: bool,
    /// Steam is the shell (Bazzite's game mode)
    pub game_mode: bool,
}

/// "go" (nothing to do), "ask", "close", "busy" or "gamemode". `choice`: '' ask, "close", "leave".
pub fn step(f: Facts, choice: &str) -> &'static str {
    if f.steam_game || !f.running || !f.input_on || choice == "leave" { "go" }
    else if f.game_mode { "gamemode" }
    else if f.game_running || f.busy { "busy" }
    else if choice == "close" { "close" }
    else { "ask" }
}

/// What `userdata/<id>/config/localconfig.vdf` says about PlayStation pads. Not written there: on.
pub fn input_on(localconfig: &str) -> bool {
    !localconfig.lines().any(|l| {
        let mut p = l.split('"').skip(1).step_by(2);
        p.next().is_some_and(|k| k.eq_ignore_ascii_case("SteamController_PSSupport")) && p.next() == Some("0")
    })
}

/// Asks Steam to close and waits until it has: at most `limit`, looking every `every`.
pub fn close_with(ask: impl FnOnce() -> bool, running: impl Fn() -> bool, limit: Duration, every: Duration) -> bool {
    if !ask() { return false }
    let t = std::time::Instant::now();
    loop {
        if !running() { return true }
        if t.elapsed() >= limit { return false }
        std::thread::sleep(every);
    }
}

fn running() -> bool {
    if !cfg!(windows) {
        // the host's programs, also from inside the Flatpak
        return obsydyn_core::host::command("pgrep").args(["-x", "steam"]).output().map(|o| o.status.success()).unwrap_or(false);
    }
    let Ok(mut s) = sysinfo::System::new() else { return false };
    s.refresh_processes_specifics(sysinfo::ProcessesToUpdate::All, true, sysinfo::ProcessRefreshKind::nothing());
    s.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case("steam.exe"))
}

fn facts(steam_game: bool) -> Facts {
    let mut f = Facts { steam_game, ..Facts::default() };
    if steam_game { return f }
    f.running = running();
    if !f.running { return f }
    let user = crate::steamacc::active_user().filter(|u| *u > 0);
    let text = user.and_then(|u| crate::sources::steam_roots().iter().find_map(|r| std::fs::read_to_string(r.join("userdata").join(u.to_string()).join("config/localconfig.vdf")).ok()));
    f.input_on = input_on(&text.unwrap_or_default());
    f.game_running = crate::steamacc::running_app() > 0;
    f.busy = crate::dl::steam_busy();
    f.game_mode = !cfg!(windows) && (std::env::var_os("GAMESCOPE_WAYLAND_DISPLAY").is_some() || std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.contains("gamescope")));
    f
}

/// The gentler way under test, OFF unless this variable holds an app id the player owns: tell Steam that
/// game is in front, which should put its desktop layout away (app-test-controller.md). Not shipped on.
const FORCE_VAR: &str = "OBSYDYN_STEAM_FORCEINPUT";
static FORCED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn force_url(app_id: &str) -> Option<String> {
    (!app_id.is_empty() && app_id.bytes().all(|b| b.is_ascii_digit())).then(|| format!("steam://forceinputappid/{app_id}"))
}

fn open(url: &str) -> bool {
    let program = if cfg!(windows) { "explorer.exe" } else { "xdg-open" };
    obsydyn_core::host::command(program).arg(url).spawn().is_ok()
}

/// The game is over: Steam gets its own layout back.
pub fn release() { if FORCED.swap(false, std::sync::atomic::Ordering::Relaxed) { open("steam://forceinputappid/0"); } }

#[tauri::command(async)]
pub async fn pad_steam_step(app: tauri::State<'_, std::sync::Mutex<crate::App>>, game: String, choice: String) -> Result<&'static str, String> {
    let g = { let a = app.lock().map_err(|e| e.to_string())?; a.store.get_game(&obsydyn_core::GameId(game)).map_err(|e| e.to_string())? };
    let Some(g) = g else { return Ok("go") };
    let steam_game = g.source == obsydyn_core::Source::Steam;
    tauri::async_runtime::spawn_blocking(move || {
        let what = step(facts(steam_game), &choice);
        if matches!(what, "ask" | "close") {
            if let Some(url) = std::env::var(FORCE_VAR).ok().and_then(|id| force_url(&id)) { if open(&url) { FORCED.store(true, std::sync::atomic::Ordering::Relaxed); return "go" } }
        }
        what
    }).await.map_err(|e| e.to_string())
}

/// True once Steam has really ended. Asked again first: a game or download may have begun meanwhile.
#[tauri::command(async)]
pub async fn pad_steam_close() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(|| {
        if step(facts(false), "close") != "close" { return !running() }
        let exe = if cfg!(windows) { crate::sources::steam_roots().into_iter().map(|r| r.join("steam.exe")).find(|p| p.is_file()) } else { Some("steam".into()) };
        let ask = || exe.is_some_and(|e| obsydyn_core::host::command(e).arg("-shutdown").spawn().is_ok());
        let gone = close_with(ask, running, Duration::from_secs(15), Duration::from_millis(500));
        // the pad comes back to the system
        if gone { std::thread::sleep(Duration::from_millis(1500)) }
        gone
    }).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn lego_through_steam_then_rocket_league() {
        // Lego is a Steam game: nothing happens
        assert_eq!(step(Facts { steam_game: true, running: true, input_on: true, ..Facts::default() }, ""), "go");
        // Steam stays open afterwards, Rocket League comes from Heroic
        let left = Facts { running: true, input_on: true, ..Facts::default() };
        assert_eq!(step(left, ""), "ask");
        assert_eq!(step(left, "close"), "close");
        assert_eq!(step(left, "leave"), "go");
        assert_eq!(step(Facts { running: false, ..left }, "close"), "go");
        assert_eq!(step(Facts { input_on: false, ..left }, "close"), "go");
        assert_eq!(step(Facts { game_running: true, ..left }, "close"), "busy");
        assert_eq!(step(Facts { busy: true, ..left }, ""), "busy");
        assert_eq!(step(Facts { game_mode: true, ..left }, "close"), "gamemode");
    }

    #[test]
    fn the_forced_layout_takes_only_a_number() {
        assert_eq!(force_url("480").as_deref(), Some("steam://forceinputappid/480"));
        assert!(force_url("").is_none() && force_url("1 & calc").is_none());
    }

    #[test]
    fn reads_the_switch_for_playstation_pads() {
        assert!(!input_on("\t\"SteamController_PSSupport\"\t\t\"0\"\n"));
        assert!(input_on("\t\"SteamController_PSSupport\"\t\t\"2\"\n\t\"SteamController_XBoxSupport\"\t\t\"0\""));
        assert!(input_on(""));
    }

    #[test]
    fn a_fake_steam_is_asked_once_and_waited_for_never_killed() {
        let left = Cell::new(3);
        let asked = Cell::new(0);
        let gone = close_with(|| { asked.set(asked.get() + 1); true }, || { left.set(left.get() - 1); left.get() > 0 }, Duration::from_secs(5), Duration::from_millis(1));
        assert!(gone && asked.get() == 1);
        assert!(!close_with(|| true, || true, Duration::from_millis(5), Duration::from_millis(1)), "stays open: given up after the limit");
        assert!(!close_with(|| false, || false, Duration::from_secs(1), Duration::from_millis(1)));
    }
}
