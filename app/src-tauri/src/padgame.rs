//! What one game can do with a PlayStation controller, for the rule that decides about the virtual
//! Xbox controller (app/src/lib/padrule.ts) and, on Linux, the Proton switch for the same.
use crate::inputdet::{self, Detect};
use obsydyn_core::Game;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;

#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct GameInput {
    pub xinput_only: bool,
    pub ps3recomp: bool,
    /// anti-cheat or online play is known, or it is Rocket League
    pub protected: bool,
    /// nothing says whether it has anti-cheat or online play: never translated unasked either
    pub unknown: bool,
    pub steam: bool,
    /// strong signs that it reads a PlayStation pad itself: it keeps the real one
    pub native: bool,
    /// from the shipped list (data/controller.json): "xbox" or "real"
    pub known: Option<&'static str>,
}

/// What the program itself names, beyond what `inputdet::detect` looks for.
#[derive(Default, Clone, Copy, Debug, PartialEq)]
pub struct Marks { pub xinput: bool, pub ps3recomp: bool, pub own_pad: bool, pub hints: bool }

pub fn marks(program: &Path) -> Marks {
    let r = inputdet::scan_file(program, &[
        b"XInputGetState", b"XInput1_4.dll", b"XINPUT1_4.dll", b"xinput1_4.dll", b"XINPUT1_3.dll", b"xinput1_3.dll", b"XInput9_1_0.dll",
        // the log line of ps3recomp's XInput reader
        b"[cellPad] XInput",
        // strong: Sony's pad library, a statically linked SDL with its own PlayStation driver
        b"libScePad", b"SDL_JOYSTICK_HIDAPI",
        // weak: raw HID can be a wheel or a mouse, a mapping variable may come from anywhere
        b"HidD_GetAttributes", b"SDL_GAMECONTROLLERCONFIG",
    ], inputdet::CAP);
    Marks { xinput: r[..7].iter().any(|x| *x), ps3recomp: r[7], own_pad: r[8] || r[9], hints: r[10] || r[11] }
}

/// (understands only XInput, is a ps3recomp port). Any sign of another way, strong or weak, is "unsure".
pub fn reads(det: &Detect, m: Marks) -> (bool, bool) {
    let other = ["SDL2", "SDL3", "Steam Input", "Rewired", "InControl", "Unity Input System"].iter().any(|l| det.has(l)) || det.sdl_type;
    ((det.has("XInput") || m.xinput) && !other && !m.own_pad && !m.hints && !m.ps3recomp, m.ps3recomp)
}

/// Strong signs only: a bare SDL2.dll or Unity's input library prove nothing. A ps3recomp port reads
/// the pad too, but wrongly over Bluetooth, so it does not count.
pub fn native(det: &Detect, m: Marks) -> bool {
    !m.ps3recomp && (m.own_pad || det.sdl_type || det.has("Rewired") || det.has("InControl"))
}

/// Anti-cheat, online games and Rocket League are left alone unless the person asks.
pub fn protected(title: &str, anticheat: Option<bool>, online: Option<bool>, anticheat_files: bool) -> bool {
    anticheat == Some(true) || online == Some(true) || anticheat_files || title.to_lowercase().contains("rocket league")
}

/// Offline for sure: a recompiled console port (its own program, no PC anti-cheat) or a database entry
/// that says there is none. Everything else is unknown.
pub fn known_offline(recomp: bool, anticheat: Option<bool>, online: Option<bool>) -> bool {
    online != Some(true) && (recomp || anticheat == Some(false))
}

/// The shipped list: by store and id, else by the title's letters and digits.
pub fn listed(store: &str, native_id: Option<&str>, title: &str) -> Option<&'static str> {
    static LIST: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    let list = LIST.get_or_init(|| serde_json::from_str(include_str!("../data/controller.json")).unwrap_or_default());
    let plain = |t: &str| t.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase();
    let games = list["games"].as_array()?;
    let e = games.iter().find(|g| g["store"] == store && g["ids"].as_array().into_iter().flatten().any(|i| native_id.is_some_and(|n| i == n)))
        .or_else(|| games.iter().find(|g| plain(g["title"].as_str().unwrap_or("")) == plain(title)))?;
    match e["needs"].as_str() { Some("real") => Some("real"), Some("xbox") => Some("xbox"), _ => None }
}

/// Kept while the folder is unchanged.
static CACHE: Mutex<Option<HashMap<String, (String, GameInput)>>> = Mutex::new(None);

/// Reads the game's folder and program. Slow the first time: never on the interface's thread.
pub fn of(g: &Game) -> GameInput {
    let folder = crate::game_folder(g);
    let program = g.exe.as_deref().filter(|p| p.is_file());
    let stamp = format!("{}:{}", folder.as_deref().map(inputdet::stamp_of).unwrap_or_default(), program.and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()).unwrap_or(0));
    if let Some((_, i)) = CACHE.lock().ok().and_then(|c| c.as_ref().and_then(|c| c.get(&g.id.0).cloned())).filter(|(s, _)| *s == stamp) { return i }
    let det = folder.as_deref().map(|f| inputdet::detect(f, false)).unwrap_or_default();
    let m = program.map(marks).unwrap_or_default();
    let (xinput_only, ps3recomp) = reads(&det, m);
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let e = crate::buttons::lookup(crate::buttons::db(), &who);
    let ac_files = folder.as_deref().and_then(crate::filepatch::anticheat_found).is_some();
    let (ac, online) = (e.and_then(|e| e.anticheat), e.and_then(|e| e.online));
    let protected = protected(&g.title, ac, online, ac_files);
    let unknown = !protected && !ps3recomp && !known_offline(g.source.key() == "recomp", ac, online);
    let i = GameInput { native: native(&det, m), known: listed(g.source.key(), g.native_id.as_deref(), &g.title), xinput_only, ps3recomp, protected, unknown, steam: g.source == obsydyn_core::Source::Steam };
    if let Ok(mut c) = CACHE.lock() { c.get_or_insert_with(HashMap::new).insert(g.id.0.clone(), (stamp, i)); }
    i
}

#[tauri::command(async)]
pub async fn pad_game_input(app: tauri::State<'_, Mutex<crate::App>>, game: String) -> Result<GameInput, String> {
    let (g, ask) = {
        let a = app.lock().map_err(|e| e.to_string())?;
        let g = a.store.get_game(&obsydyn_core::GameId(game)).map_err(|e| e.to_string())?;
        let ask = g.as_ref().and_then(|g| crate::nosteam::ask(&a.store, g, None));
        (g, ask)
    };
    let Some(g) = g else { return Ok(GameInput::default()) };
    tauri::async_runtime::spawn_blocking(move || {
        let mut i = of(&g);
        // started without Steam, nothing translates the pad for the game: Obsydyn's own rules apply
        if ask.is_some_and(|q| matches!(crate::nosteam::decide(&q), crate::nosteam::Decision::Direct(_))) { i.steam = false }
        i
    }).await.map_err(|e| e.to_string())
}

/// A Windows game on Linux, started without Steam: Proton hands a PlayStation pad to games as raw HID,
/// which a game that only knows XInput never sees. This is Proton's own switch for the four Sony pads
/// (one device for the game either way, so nothing is pressed twice). `choice` is the game's saved one.
pub fn proton_env(i: GameInput, choice: &str) -> Option<(&'static str, &'static str)> {
    let needs = i.known == Some("xbox") || i.xinput_only || i.ps3recomp;
    let wanted = match choice { "original" => false, "bridge" => true, _ => needs && !i.protected && !i.unknown && !i.steam && !i.native && i.known != Some("real") };
    wanted.then_some(("PROTON_DISABLE_HIDRAW", "0x054C/0x05C4,0x054C/0x09CC,0x054C/0x0BA0,0x054C/0x0CE6,0x054C/0x0DF2"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn det(libs: &[&str]) -> Detect { Detect { libs: libs.iter().map(|s| s.to_string()).collect(), ..Detect::default() } }

    #[test]
    fn only_xinput_means_no_other_way_to_a_dualsense() {
        let m = Marks { xinput: true, ..Marks::default() };
        assert_eq!(reads(&det(&[]), m), (true, false));
        assert_eq!(reads(&det(&["XInput"]), Marks::default()), (true, false));
        for l in ["SDL2", "SDL3", "Steam Input", "Rewired", "InControl", "Unity Input System"] { assert!(!reads(&det(&["XInput", l]), m).0, "{l}") }
        assert!(!reads(&det(&["XInput"]), Marks { own_pad: true, ..m }).0);
        assert!(!reads(&det(&[]), Marks::default()).0);
        assert!(native(&det(&["Rewired"]), m) && native(&det(&[]), Marks { own_pad: true, ..m }) && !native(&det(&[]), Marks { own_pad: true, ps3recomp: true, ..m }));
        // weak signs prove nothing either way
        for d in [det(&["XInput", "SDL2"]), det(&["XInput", "Unity Input System"])] { assert!(!native(&d, m) && !reads(&d, m).0) }
        assert!(!native(&det(&["XInput"]), Marks { hints: true, ..m }) && !reads(&det(&["XInput"]), Marks { hints: true, ..m }).0);
    }

    #[test]
    fn a_ps3recomp_port_is_known_by_its_own_log_line() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("port.exe");
        std::fs::write(&p, b"MZ..XInput1_4.dll..[cellPad] XInput from %ls..HidD_GetAttributes..").unwrap();
        assert_eq!(marks(&p), Marks { xinput: true, ps3recomp: true, own_pad: false, hints: true });
        assert_eq!(reads(&det(&[]), marks(&p)), (false, true));
    }

    #[test]
    fn online_anticheat_and_rocket_league_are_protected() {
        assert!(protected("Rocket League\u{ae}", None, None, false));
        assert!(protected("x", Some(true), None, false) && protected("x", None, Some(true), false) && protected("x", None, None, true));
        assert!(!protected("MotorStorm: Pacific Rift", Some(false), None, false));
    }

    #[test]
    fn unknown_anticheat_is_not_taken_for_none() {
        assert!(!known_offline(false, None, None), "Forza Horizon 5 has no entry: left alone");
        assert!(!known_offline(true, None, Some(true)));
        assert!(known_offline(true, None, None) && known_offline(false, Some(false), None));
        assert!(proton_env(GameInput { xinput_only: true, unknown: true, ..GameInput::default() }, "").is_none());
    }

    #[test]
    fn the_list_is_sourced_and_rocket_league_keeps_its_pad() {
        let v: serde_json::Value = serde_json::from_str(include_str!("../data/controller.json")).unwrap();
        let g = v["games"].as_array().unwrap();
        assert!((30..=60).contains(&g.len()));
        assert!(g.iter().all(|x| x["source"].as_str().unwrap_or("").starts_with("https://") && matches!(x["needs"].as_str(), Some("real" | "xbox"))));
        assert_eq!(listed("epic", Some("Sugar"), "Rocket League\u{ae}"), Some("real"));
        assert_eq!(listed("recomp", None, "MotorStorm: Pacific Rift"), None);
    }

    #[test]
    fn proton_is_told_only_where_the_game_needs_it() {
        let xi = GameInput { xinput_only: true, ..GameInput::default() };
        assert_eq!(proton_env(xi, "").map(|e| e.0), Some("PROTON_DISABLE_HIDRAW"));
        assert!(proton_env(xi, "original").is_none());
        assert!(proton_env(GameInput::default(), "").is_none());
        assert!(proton_env(GameInput::default(), "bridge").is_some());
        assert!(proton_env(GameInput { protected: true, ..xi }, "").is_none());
        assert!(proton_env(GameInput { steam: true, ..xi }, "").is_none());
    }
}
