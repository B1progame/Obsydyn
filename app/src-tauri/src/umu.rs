//! Windows games on Linux through umu-launcher (`umu-run`): the same launcher Heroic, Lutris and
//! Faugus use. Obsydyn gives each game its own Windows folder ("prefix") under its data folder,
//! runs a Windows installer in it, finds the installed program, looks the game up in the umu
//! database (so protonfixes applies the right fixes by `GAMEID`) and starts it with the per-game
//! Proton settings. Nothing is downloaded silently: umu-launcher itself is only detected, and the
//! person is shown how to install it. Research and sources: docs/research/proton-setup.md.
//! The pure parts (command building, prefix path, installer detection, database lookup) are
//! tested on every platform; starting programs only happens on Linux.

use crate::{customs, err, App, Custom, Shared};
use obsydyn_core::run::LaunchSpec;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

// ---- per-game settings ----

/// A game's Proton settings, saved as JSON in the setting `proton:<game id>`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Cfg {
    /// set up through Obsydyn's Proton setup
    pub managed: bool,
    /// "" = the best Proton found (else umu's own); "GE-Proton" = umu fetches the newest GE-Proton; a name or folder
    pub proton: String,
    /// DXVK and VKD3D-Proton (Direct3D through Vulkan). Off: Wine's own Direct3D.
    pub dxvk: bool,
    pub fsr: bool,
    pub mangohud: bool,
    pub gamemode: bool,
    /// one `NAME=value` per line
    pub env: String,
    pub args: String,
    /// the umu id, "" = umu-default
    pub game_id: String,
    /// the umu store: gog, egs, humble, itchio ... ; "" = none
    pub store: String,
    /// winetricks verbs, separated by spaces (advanced)
    pub winetricks: String,
    /// set LANG and LC_ALL for the game from its language choice (many games follow the Windows locale)
    pub lang_env: bool,
    /// while the installer has not been run to the end: its path
    pub installer: String,
    pub gog_id: String,
    /// DLLs that load the game's own copy before Wine's (mods such as dinput8 or version), names separated by spaces
    pub dll: String,
    /// "" = automatic, else one of `noesync`, `nofsync`, `nontsync`, `none` (all off): what Proton documents to switch off
    pub sync: String,
    /// native Wayland window (GE-Proton, `PROTON_ENABLE_WAYLAND`)
    pub wayland: bool,
    /// HDR output (GE-Proton, `PROTON_ENABLE_HDR`)
    pub hdr: bool,
    /// force the large-address-aware flag (`PROTON_FORCE_LARGE_ADDRESS_AWARE`), for older 32-bit games that run out of memory
    pub laa: bool,
    /// write Proton's debug log (`PROTON_LOG`) into the game's own Windows folder
    pub log: bool,
}

impl Default for Cfg {
    fn default() -> Self {
        Cfg { managed: false, proton: String::new(), dxvk: true, fsr: false, mangohud: false, gamemode: false, env: String::new(), args: String::new(), game_id: String::new(), store: String::new(), winetricks: String::new(), lang_env: false, installer: String::new(), gog_id: String::new(), dll: String::new(), sync: String::new(), wayland: false, hdr: false, laa: false, log: false }
    }
}

pub fn parse_cfg(json: Option<&str>) -> Cfg {
    json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default()
}

pub fn load_cfg(a: &App, game: &str) -> Cfg {
    parse_cfg(a.store.get_setting(None, &format!("proton:{game}")).ok().flatten().as_deref())
}

fn save_cfg(a: &App, game: &str, c: &Cfg) -> Result<(), String> {
    a.store.set_setting(None, &format!("proton:{game}"), &serde_json::to_string(c).map_err(err)?).map_err(err)
}

// ---- prefix ----

/// A game's own Windows folder: `<prefixes>/<game id with letters, digits and - only>`.
pub fn prefix_dir(prefixes: &Path, game: &str) -> PathBuf {
    let safe: String = game.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
    prefixes.join(safe)
}

// ---- what is installed ----

#[derive(Serialize, Clone, Debug)]
pub struct ProtonInfo { pub name: String, pub path: String }

#[derive(Serialize, Debug)]
pub struct Status {
    pub linux: bool,
    pub umu: Option<String>,
    pub protons: Vec<ProtonInfo>,
    pub mangohud: bool,
    pub gamemode: bool,
    /// umu fetches GE-Proton by itself when `PROTONPATH=GE-Proton` (needs a network on first use)
    pub ge_auto: bool,
    /// how to install umu-launcher on this system, in words
    pub install_hint: String,
}

/// How to get umu-launcher, from the text of /etc/os-release. Obsydyn never installs it by itself.
pub fn install_hint(os_release: &str) -> String {
    let get = |k: &str| os_release.lines().find_map(|l| l.strip_prefix(&format!("{k}=")).map(|v| v.trim().trim_matches('"').to_lowercase())).unwrap_or_default();
    let (id, like) = (get("ID"), get("ID_LIKE"));
    let any = |w: &str| id == w || like.split_whitespace().any(|x| x == w);
    let site = "More: https://github.com/Open-Wine-Components/umu-launcher";
    if id == "bazzite" { return format!("Bazzite includes umu-launcher in recent images. Update Bazzite and restart, then check again. {site}") }
    if any("arch") { return format!("Install it with: sudo pacman -S umu-launcher. {site}") }
    if id == "nobara" || any("fedora") { return format!("Install it with: sudo dnf install umu-launcher (on an image-based Fedora system, layer it with rpm-ostree install umu-launcher and restart). {site}") }
    if any("nixos") || id == "nixos" { return format!("umu-launcher is in nixpkgs since 25.05. {site}") }
    format!("Install the umu-launcher package from your distribution if it has one, or build it as its page describes. {site}")
}

fn tool_on_path(name: &str) -> Option<PathBuf> { crate::proton::on_path(name) }

pub fn find_umu() -> Option<PathBuf> { tool_on_path("umu-run") }

pub fn status(steam_roots: &[PathBuf]) -> Status {
    let os = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    Status {
        linux: !cfg!(windows),
        umu: find_umu().map(|p| p.to_string_lossy().to_string()),
        protons: crate::proton::protons(steam_roots).into_iter().map(|p| ProtonInfo { name: p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), path: p.to_string_lossy().to_string() }).collect(),
        mangohud: tool_on_path("mangohud").is_some(),
        gamemode: tool_on_path("gamemoderun").is_some(),
        ge_auto: true,
        install_hint: install_hint(&os),
    }
}

// ---- the command ----

/// The tools found on this PC.
pub struct Tools { pub umu: PathBuf, pub mangohud: bool, pub gamemode: Option<PathBuf> }

/// `PROTONPATH` for a choice: nothing (umu picks its own), "GE-Proton" (umu downloads the newest), a
/// full path, or the name of a detected Proton.
pub fn proton_path(choice: &str, detected: &[PathBuf]) -> Option<String> {
    let c = choice.trim();
    if c.is_empty() { return detected.first().map(|p| p.to_string_lossy().to_string()) }
    if c == "GE-Proton" || c == "UMU-Proton" { return Some(c.to_string()) }
    if Path::new(c).is_absolute() { return Some(c.to_string()) }
    Some(detected.iter().find(|p| p.file_name().map(|n| n.to_string_lossy() == c).unwrap_or(false)).map(|p| p.to_string_lossy().to_string()).unwrap_or_else(|| c.to_string()))
}

/// A GAMEID umu will accept: `umu-` and letters, digits, dashes and underscores.
pub fn valid_game_id(s: &str) -> bool {
    s.starts_with("umu-") && s.len() > 4 && s.len() < 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

const STORES: [&str; 11] = ["amazon", "battlenet", "ea", "egs", "gog", "humble", "itchio", "steam", "ubisoft", "umu", "zoomplatform"];

/// `NAME=value` lines to pairs; anything that is not a plain variable name is dropped.
pub fn parse_env(text: &str) -> Vec<(String, String)> {
    text.lines().filter_map(|l| {
        let (k, v) = l.trim().split_once('=')?;
        let k = k.trim();
        (!k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') && !k.starts_with(|c: char| c.is_ascii_digit())).then(|| (k.to_string(), v.trim().to_string()))
    }).collect()
}

/// The locale for a language code, for `LANG` and `LC_ALL`.
pub fn locale_for(code: &str) -> Option<&'static str> {
    Some(match code {
        "en" => "en_US.UTF-8", "de" => "de_DE.UTF-8", "fr" => "fr_FR.UTF-8", "es" => "es_ES.UTF-8", "it" => "it_IT.UTF-8", "pt" => "pt_BR.UTF-8", "pl" => "pl_PL.UTF-8", "nl" => "nl_NL.UTF-8", "tr" => "tr_TR.UTF-8", "pt-BR" => "pt_BR.UTF-8",
        "ru" => "ru_RU.UTF-8", "ja" => "ja_JP.UTF-8", "ko" => "ko_KR.UTF-8", "zh" => "zh_CN.UTF-8", "nl" => "nl_NL.UTF-8", "tr" => "tr_TR.UTF-8", "sv" => "sv_SE.UTF-8", "cs" => "cs_CZ.UTF-8",
        _ => return None,
    })
}

fn set_env(env: &mut Vec<(String, String)>, k: &str, v: &str) {
    env.retain(|(e, _)| e != k);
    env.push((k.into(), v.into()));
}

/// The variables the per-game switches set. Names and meanings are the ones Proton and GE-Proton document
/// (their READMEs): `PROTON_USE_WINED3D`, `PROTON_NO_ESYNC` / `PROTON_NO_FSYNC` / `PROTON_NO_NTSYNC`,
/// `PROTON_ENABLE_WAYLAND`, `PROTON_ENABLE_HDR`, `PROTON_FORCE_LARGE_ADDRESS_AWARE`, `PROTON_LOG` with
/// `PROTON_LOG_DIR`; and Wine's `WINEDLLOVERRIDES`. Also used when a game starts through Proton without umu.
pub fn tweak_env(prefix: &Path, cfg: &Cfg) -> Vec<(String, String)> {
    let mut e: Vec<(String, String)> = Vec::new();
    if !cfg.dxvk { set_env(&mut e, "PROTON_USE_WINED3D", "1") }
    match cfg.sync.as_str() {
        "noesync" => set_env(&mut e, "PROTON_NO_ESYNC", "1"),
        "nofsync" => set_env(&mut e, "PROTON_NO_FSYNC", "1"),
        "nontsync" => set_env(&mut e, "PROTON_NO_NTSYNC", "1"),
        "none" => { for k in ["PROTON_NO_ESYNC", "PROTON_NO_FSYNC", "PROTON_NO_NTSYNC"] { set_env(&mut e, k, "1") } }
        _ => {}
    }
    if cfg.wayland { set_env(&mut e, "PROTON_ENABLE_WAYLAND", "1") }
    if cfg.hdr { set_env(&mut e, "PROTON_ENABLE_HDR", "1") }
    if cfg.laa { set_env(&mut e, "PROTON_FORCE_LARGE_ADDRESS_AWARE", "1") }
    if cfg.log { set_env(&mut e, "PROTON_LOG", "1"); set_env(&mut e, "PROTON_LOG_DIR", &prefix.to_string_lossy()) }
    let dll = crate::tricks::dll_overrides(&crate::tricks::dll_names(&cfg.dll));
    if !dll.is_empty() { set_env(&mut e, "WINEDLLOVERRIDES", &dll) }
    e
}

/// The umu environment for a game: its prefix, id, store, Proton and the switches.
pub fn game_env(prefix: &Path, cfg: &Cfg, detected: &[PathBuf], tools_have_mangohud: bool, locale: Option<&str>) -> Vec<(String, String)> {
    let mut env = Vec::new();
    set_env(&mut env, "WINEPREFIX", &prefix.to_string_lossy());
    set_env(&mut env, "GAMEID", if valid_game_id(&cfg.game_id) { &cfg.game_id } else { "umu-default" });
    let store = cfg.store.trim().to_lowercase();
    if STORES.contains(&store.as_str()) { set_env(&mut env, "STORE", &store) }
    if let Some(p) = proton_path(&cfg.proton, detected) { set_env(&mut env, "PROTONPATH", &p) }
    for (k, v) in tweak_env(prefix, cfg) { set_env(&mut env, &k, &v) }
    if cfg.fsr { set_env(&mut env, "WINE_FULLSCREEN_FSR", "1") }
    if cfg.mangohud && tools_have_mangohud { set_env(&mut env, "MANGOHUD", "1") }
    if cfg.lang_env { if let Some(l) = locale { set_env(&mut env, "LANG", l); set_env(&mut env, "LC_ALL", l) } }
    // the person's own variables come last and win
    for (k, v) in parse_env(&cfg.env) { set_env(&mut env, &k, &v) }
    env
}

/// The game, started through `umu-run` (and `gamemoderun` in front of it when asked and installed).
pub fn build(spec: LaunchSpec, prefix: &Path, cfg: &Cfg, detected: &[PathBuf], tools: &Tools, locale: Option<&str>) -> LaunchSpec {
    let mut env = spec.env.clone();
    for (k, v) in game_env(prefix, cfg, detected, tools.mangohud, locale) { set_env(&mut env, &k, &v) }
    let cwd = spec.cwd.clone().or_else(|| spec.program.parent().map(|p| p.to_path_buf()));
    let mut game = vec![spec.program.to_string_lossy().to_string()];
    game.extend(spec.args);
    game.extend(obsydyn_adapters::split_args(&cfg.args));
    let (program, args) = match (&tools.gamemode, cfg.gamemode) {
        (Some(gm), true) => (gm.clone(), std::iter::once(tools.umu.to_string_lossy().to_string()).chain(game).collect()),
        _ => (tools.umu.clone(), game),
    };
    LaunchSpec { program, args, cwd, env, watch: None, learn: false }
}

/// The game started through umu when umu-launcher is installed (None: it is not, the caller uses Proton or Wine).
pub fn wrap(spec: LaunchSpec, game: &str, prefixes: &Path, cfg: &Cfg, steam_roots: &[PathBuf], locale: Option<&str>) -> Result<Option<LaunchSpec>, String> {
    let Some(umu) = find_umu() else { return Ok(None) };
    let prefix = prefix_dir(prefixes, game);
    std::fs::create_dir_all(&prefix).map_err(err)?;
    let tools = Tools { umu, mangohud: tool_on_path("mangohud").is_some(), gamemode: tool_on_path("gamemoderun") };
    Ok(Some(build(spec, &prefix, cfg, &crate::proton::protons(steam_roots), &tools, locale)))
}

/// An installer through umu: a program as it is, an .msi through msiexec.
pub fn installer_spec(installer: &Path, prefix: &Path, cfg: &Cfg, detected: &[PathBuf], tools: &Tools) -> LaunchSpec {
    let is_msi = installer.extension().map(|e| e.eq_ignore_ascii_case("msi")).unwrap_or(false);
    let base = if is_msi {
        LaunchSpec { program: PathBuf::from("msiexec"), args: vec!["/i".into(), installer.to_string_lossy().to_string()], cwd: installer.parent().map(|p| p.to_path_buf()), ..Default::default() }
    } else {
        LaunchSpec { program: installer.to_path_buf(), cwd: installer.parent().map(|p| p.to_path_buf()), ..Default::default() }
    };
    // installers run without the performance helpers
    let plain = Cfg { mangohud: false, gamemode: false, args: String::new(), ..cfg.clone() };
    build(base, prefix, &plain, detected, tools, None)
}

/// `umu-run winetricks -q <verbs>` in the game's prefix (the typed verbs of the expert field). Only plain verb names pass.
pub fn winetricks_spec(verbs: &str, prefix: &Path, cfg: &Cfg, detected: &[PathBuf], tools: &Tools) -> Option<LaunchSpec> {
    let v = crate::tricks::verb_list(verbs)?;
    crate::tricks::components_spec(&crate::tricks::Backend::Umu(tools), &v, prefix, cfg, detected)
}

// ---- installers ----

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct InstallerInfo {
    pub path: String,
    /// "gog" (a GOG offline installer), "msi" or "setup"
    pub kind: String,
    pub title: String,
}

fn words_title(tokens: &[&str]) -> String {
    tokens.iter().filter(|t| !t.is_empty()).map(|t| { let mut c = t.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default() }).collect::<Vec<_>>().join(" ")
}

/// A GOG installer's file name, `setup_the_witcher_3_4.04_(28192).exe`, as a title: the words before the version.
pub fn gog_title(file_name: &str) -> Option<String> {
    let stem = file_name.rsplit_once('.').map(|x| x.0).unwrap_or(file_name);
    let rest = stem.strip_prefix("setup_").or_else(|| stem.strip_prefix("Setup_"))?;
    let mut words = Vec::new();
    for t in rest.split('_') {
        let version = t.starts_with('(') || t.starts_with('v') && t[1..].starts_with(|c: char| c.is_ascii_digit()) || t.starts_with(|c: char| c.is_ascii_digit()) && t.contains('.');
        if version { break }
        words.push(t);
    }
    (!words.is_empty()).then(|| words_title(&words))
}

/// What a file is if it is a Windows installer.
pub fn installer_info(p: &Path) -> Option<InstallerInfo> {
    let name = p.file_name()?.to_string_lossy().to_string();
    let lower = name.to_lowercase();
    let ext = p.extension()?.to_string_lossy().to_lowercase();
    let stem = lower.rsplit_once('.').map(|x| x.0).unwrap_or(&lower).to_string();
    let path = p.to_string_lossy().to_string();
    if ext == "msi" { return Some(InstallerInfo { path, kind: "msi".into(), title: words_title(&stem.split(|c: char| c == '_' || c == ' ' || c == '-').collect::<Vec<_>>()) }) }
    if ext != "exe" { return None }
    // GOG: setup_<name>_<version>_(<build>).exe, the build number in brackets
    if lower.starts_with("setup_") && stem.contains("_(") && stem.ends_with(')') || lower.starts_with("setup_") && gog_title(&name).is_some() && stem.matches('.').count() >= 1 {
        return Some(InstallerInfo { path, kind: "gog".into(), title: gog_title(&name).unwrap_or_default() });
    }
    let generic = stem == "setup" || stem == "install" || stem == "installer" || stem.starts_with("setup_") || stem.starts_with("setup-") || stem.starts_with("install_") || stem.ends_with("_setup") || stem.ends_with("-setup") || stem.ends_with("_installer") || stem.ends_with("-installer");
    if !generic { return None }
    let tokens: Vec<&str> = stem.split(|c: char| c == '_' || c == '-' || c == ' ').filter(|t| !["setup", "install", "installer", "win", "windows"].contains(t)).collect();
    Some(InstallerInfo { path, kind: "setup".into(), title: words_title(&tokens) })
}

/// A file or a folder (two levels deep) with a Windows installer in it; GOG's first.
pub fn find_installer(path: &Path) -> Option<InstallerInfo> {
    if path.is_file() { return installer_info(path) }
    let mut found: Vec<InstallerInfo> = Vec::new();
    for e in std::fs::read_dir(path).into_iter().flatten().flatten() {
        let p = e.path();
        if p.is_file() { found.extend(installer_info(&p)) }
        else if p.is_dir() { for f in std::fs::read_dir(&p).into_iter().flatten().flatten() { if f.path().is_file() { found.extend(installer_info(&f.path())) } } }
    }
    found.sort_by_key(|i| (i.kind != "gog", i.path.len()));
    found.into_iter().next()
}

// ---- finding the installed program ----

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Cand { pub exe: String, pub name: String, pub why: String, pub score: i32 }

/// The path `rel` below `dir`, matching file and folder names without regard to case (Windows paths on Linux).
fn resolve_ci(dir: &Path, rel: &str) -> Option<PathBuf> {
    let mut cur = dir.to_path_buf();
    for part in rel.split(['\\', '/']).filter(|p| !p.is_empty() && *p != ".") {
        let direct = cur.join(part);
        if direct.exists() { cur = direct; continue }
        let hit = std::fs::read_dir(&cur).ok()?.flatten().find(|e| e.file_name().to_string_lossy().eq_ignore_ascii_case(part))?;
        cur = hit.path();
    }
    Some(cur)
}

/// What a GOG game folder's `goggame-<id>.info` says: the product id and the main program.
pub fn gog_info(dir: &Path) -> Option<(String, Option<PathBuf>)> {
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let n = e.file_name().to_string_lossy().to_lowercase();
        if !(n.starts_with("goggame-") && n.ends_with(".info")) { continue }
        let text = std::fs::read_to_string(e.path()).ok()?;
        let v: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
        let id = v.get("gameId").map(|g| g.as_str().map(String::from).unwrap_or_else(|| g.to_string())).unwrap_or_default();
        let exe = v.get("playTasks").and_then(|t| t.as_array()).and_then(|tasks| {
            let primary = tasks.iter().find(|t| t.get("isPrimary").and_then(|p| p.as_bool()) == Some(true)).or_else(|| tasks.iter().find(|t| t.get("path").is_some()));
            primary.and_then(|t| t.get("path")).and_then(|p| p.as_str()).and_then(|p| resolve_ci(dir, p))
        });
        return Some((id, exe)).filter(|(i, _)| !i.is_empty());
    }
    None
}

const SKIP_DIRS: [&str; 14] = ["common files", "internet explorer", "windows media player", "windows nt", "windows defender", "windowspowershell", "reference assemblies", "microsoft", "wine", "windows photo viewer", "modifiablewindowsapps", "msbuild", "dotnet", "_commonredist"];
const SKIP_EXE: [&str; 15] = ["unins", "uninst", "vc_redist", "vcredist", "dxsetup", "dotnet", "crashhandler", "crashreport", "unitycrash", "redist", "installer", "updater", "setup", "helper", "dxwebsetup"];

/// The programs a finished install may have left in the prefix: GOG's own main program first, then
/// the biggest likely game programs from Program Files and GOG folders.
pub fn candidates(prefix: &Path) -> Vec<Cand> {
    let c = prefix.join("pfx/drive_c");
    let drive = if c.is_dir() { c } else { prefix.join("drive_c") };
    let mut out: Vec<Cand> = Vec::new();
    for root in ["GOG Games", "Program Files", "Program Files (x86)", "Games"] {
        let Some(r) = resolve_ci(&drive, root) else { continue };
        for g in std::fs::read_dir(&r).into_iter().flatten().flatten() {
            let gp = g.path();
            if !gp.is_dir() || SKIP_DIRS.contains(&g.file_name().to_string_lossy().to_lowercase().as_str()) { continue }
            if let Some((_, Some(exe))) = gog_info(&gp) { if exe.is_file() { out.push(Cand { name: exe.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), exe: exe.to_string_lossy().to_string(), why: "GOG says this starts the game".into(), score: 100 }) } }
            let mut stack = vec![(gp.clone(), 0usize)];
            while let Some((d, depth)) = stack.pop() {
                for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
                    let p = e.path();
                    let n = e.file_name().to_string_lossy().to_lowercase();
                    if p.is_dir() { if depth < 2 { stack.push((p, depth + 1)) } continue }
                    if !n.ends_with(".exe") || SKIP_EXE.iter().any(|s| n.contains(s)) { continue }
                    let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
                    if size < 200_000 { continue }
                    let folder = gp.file_name().map(|f| f.to_string_lossy().to_lowercase()).unwrap_or_default();
                    let squash = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).collect::<String>();
                    let named = { let (a, b) = (squash(&n.trim_end_matches(".exe")), squash(&folder)); a.len() >= 3 && (b.contains(&a) || a.contains(&b)) };
                    let score = 10 + (size / 5_000_000).min(30) as i32 + if named { 25 } else { 0 } - depth as i32 * 3;
                    out.push(Cand { name: e.file_name().to_string_lossy().to_string(), exe: p.to_string_lossy().to_string(), why: if named { "its name matches the folder".into() } else { "a program in the installed folder".into() }, score });
                }
            }
        }
    }
    out.sort_by(|a, b| b.score.cmp(&a.score).then(a.exe.cmp(&b.exe)));
    let mut seen = std::collections::HashSet::new();
    out.retain(|c| seen.insert(c.exe.to_lowercase()));
    out.truncate(12);
    out
}

/// The GOG product id of a game installed in the prefix (from its `goggame-<id>.info`).
pub fn installed_gog_id(prefix: &Path) -> Option<String> {
    let c = prefix.join("pfx/drive_c");
    let drive = if c.is_dir() { c } else { prefix.join("drive_c") };
    for root in ["GOG Games", "Program Files", "Program Files (x86)", "Games"] {
        let Some(r) = resolve_ci(&drive, root) else { continue };
        for g in std::fs::read_dir(&r).into_iter().flatten().flatten() { if let Some((id, _)) = gog_info(&g.path()) { return Some(id) } }
    }
    None
}

// ---- the umu database ----

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DbRow { pub title: String, pub store: String, pub codename: String, pub umu_id: String }

fn csv_fields(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut q = false;
    let mut it = line.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' if q && it.peek() == Some(&'"') => { cur.push('"'); it.next(); }
            '"' => q = !q,
            ',' if !q => out.push(std::mem::take(&mut cur)),
            _ => cur.push(c),
        }
    }
    out.push(cur);
    out
}

/// umu-database.csv: TITLE, STORE, CODENAME, UMU_ID, then optional columns.
pub fn parse_db(text: &str) -> Vec<DbRow> {
    text.lines().skip(1).filter_map(|l| {
        let f = csv_fields(l.trim_end_matches('\r'));
        (f.len() >= 4 && valid_game_id(f[3].trim())).then(|| DbRow { title: f[0].trim().into(), store: f[1].trim().to_lowercase(), codename: f[2].trim().into(), umu_id: f[3].trim().into() })
    }).collect()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Found { pub title: String, pub store: String, pub umu_id: String, /// "store id" or "title"
    pub by: String }

/// The database row for a game: by its GOG product id first, then by its title (letters and digits, any case).
pub fn lookup(rows: &[DbRow], title: &str, gog_id: Option<&str>) -> Option<Found> {
    let found = |r: &DbRow, by: &str| Found { title: r.title.clone(), store: if r.store == "none" { String::new() } else { r.store.clone() }, umu_id: r.umu_id.clone(), by: by.into() };
    if let Some(id) = gog_id.filter(|i| !i.is_empty()) {
        if let Some(r) = rows.iter().find(|r| r.store == "gog" && r.codename == id) { return Some(found(r, "store id")) }
    }
    let t = crate::buttons::norm(title);
    if t.len() < 3 { return None }
    let hits: Vec<&DbRow> = rows.iter().filter(|r| crate::buttons::norm(&r.title) == t).collect();
    // the same game in the stores a DRM-free copy comes from first
    ["gog", "humble", "itchio", "none", "steam"].iter().find_map(|s| hits.iter().find(|r| r.store == *s)).or(hits.first()).map(|r| found(r, "title"))
}

const DB_URL: &str = "https://raw.githubusercontent.com/Open-Wine-Components/umu-database/main/umu-database.csv";

/// The database text: the saved copy when it is under a week old, else a fresh download (a stale copy when offline).
pub fn db_text(dir: &Path) -> Result<String, String> {
    let file = dir.join("umu-database.csv");
    let age = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|d| d.as_secs());
    if let (Some(a), Ok(t)) = (age, std::fs::read_to_string(&file)) { if a < 7 * 86400 { return Ok(t) } }
    let fresh = ureq::get(DB_URL).timeout(std::time::Duration::from_secs(15)).call().map_err(|e| e.to_string()).and_then(|r| r.into_string().map_err(|e| e.to_string()));
    match fresh {
        Ok(t) if t.starts_with("TITLE") => { let _ = std::fs::create_dir_all(dir); let _ = std::fs::write(&file, &t); Ok(t) }
        Ok(_) => std::fs::read_to_string(&file).map_err(|_| "The umu database had an unexpected format".to_string()),
        Err(e) => std::fs::read_to_string(&file).map_err(|_| format!("Could not load the umu database ({e}). Obsydyn uses umu-default.")),
    }
}

// ---- commands ----

fn data_dir(h: &tauri::AppHandle) -> Result<PathBuf, String> { use tauri::Manager; h.path().app_data_dir().map_err(err) }

#[tauri::command(async)]
pub fn proton_status() -> Status { status(&crate::sources::steam_roots()) }

/// What the folder or file is: a Windows installer (with a title from its name), or not.
#[tauri::command(async)]
pub fn proton_probe(path: String) -> Option<InstallerInfo> {
    if cfg!(windows) { return None }
    find_installer(Path::new(path.trim().trim_matches('"')))
}

/// The umu database row for a title (and a GOG product id when known). None: umu-default is used.
#[tauri::command]
pub async fn proton_lookup(h: tauri::AppHandle, title: String, gog_id: Option<String>) -> Result<Option<Found>, String> {
    let dir = data_dir(&h)?;
    tauri::async_runtime::spawn_blocking(move || db_text(&dir).map(|t| lookup(&parse_db(&t), &title, gog_id.as_deref()))).await.map_err(err)?
}

#[derive(Serialize)]
pub struct Added { pub id: String, pub prefix: String }

/// Adds a Windows game for Proton: a normal game tile whose settings say it is set up through Obsydyn.
/// With `installer`, the tile starts as the installer until the installed program is chosen.
#[tauri::command(async)]
pub fn proton_add(app: Shared, h: tauri::AppHandle, title: String, exe: String, installer: bool, game_id: Option<String>, store: Option<String>, gog_id: Option<String>) -> Result<Added, String> {
    let a = app.lock().map_err(err)?;
    let path = PathBuf::from(exe.trim().trim_matches('"'));
    if !path.exists() { return Err(format!("{} was not found", path.display())) }
    let title = if title.trim().is_empty() { obsydyn_adapters::title_for(&path) } else { title.trim().to_string() };
    let mut list = customs(&a);
    let key = format!("{}-{}", title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).take(24).collect::<String>(), list.len() + 1);
    let c = Custom { key, title, exe: path.to_string_lossy().into(), args: String::new() };
    let g = crate::custom_game(&c);
    list.push(c);
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    a.store.upsert_game(&g).map_err(err)?;
    let cfg = Cfg { managed: true, game_id: game_id.filter(|i| valid_game_id(i)).unwrap_or_default(), store: store.unwrap_or_default(), gog_id: gog_id.unwrap_or_default(), installer: if installer { path.to_string_lossy().into() } else { String::new() }, ..Default::default() };
    save_cfg(&a, &g.id.0, &cfg)?;
    let prefix = prefix_dir(&data_dir(&h)?.join("prefixes"), &g.id.0);
    Ok(Added { id: g.id.0, prefix: prefix.to_string_lossy().into() })
}

fn tools_or_err() -> Result<Tools, String> {
    let umu = find_umu().ok_or("umu-launcher is not installed")?;
    Ok(Tools { umu, mangohud: tool_on_path("mangohud").is_some(), gamemode: tool_on_path("gamemoderun") })
}

/// Runs a spec in the background and tells the screen (`obs-proton`) when it ends.
fn run_and_tell(h: tauri::AppHandle, id: String, what: &'static str, spec: LaunchSpec) -> Result<(), String> {
    use tauri::Emitter;
    // on the host: a Flatpak has no umu of its own
    let mut env = spec.env.clone();
    for (k, v) in obsydyn_core::host::screen_env() { if !env.iter().any(|(e, _)| *e == k) { env.push((k, v)) } }
    let mut cmd = obsydyn_core::host::command_in(&spec.program, &spec.args, spec.cwd.as_deref().filter(|d| d.is_dir()), &env);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start it: {e}"))?;
    std::thread::spawn(move || {
        let ok = child.wait().map(|s| s.success()).unwrap_or(false);
        let _ = h.emit("obs-proton", serde_json::json!({ "id": id, "what": what, "ok": ok }));
    });
    Ok(())
}

/// Starts the game's installer in its prefix. The screen hears `obs-proton` when it closes.
#[tauri::command(async)]
pub fn proton_run_installer(app: Shared, h: tauri::AppHandle, id: String) -> Result<(), String> {
    let (cfg, tools) = { let a = app.lock().map_err(err)?; (load_cfg(&a, &id), tools_or_err()?) };
    if cfg.installer.is_empty() { return Err("This game has no installer to run".into()) }
    let prefix = prefix_dir(&data_dir(&h)?.join("prefixes"), &id);
    std::fs::create_dir_all(&prefix).map_err(err)?;
    let spec = installer_spec(Path::new(&cfg.installer), &prefix, &cfg, &crate::proton::protons(&crate::sources::steam_roots()), &tools);
    run_and_tell(h, id, "installer", spec)
}

#[derive(Serialize)]
pub struct Installed { pub candidates: Vec<Cand>, pub gog_id: Option<String> }

/// The programs the installer left in the prefix, and the GOG product id when it is a GOG game.
#[tauri::command(async)]
pub fn proton_candidates(h: tauri::AppHandle, id: String) -> Result<Installed, String> {
    let prefix = prefix_dir(&data_dir(&h)?.join("prefixes"), &id);
    Ok(Installed { candidates: candidates(&prefix), gog_id: installed_gog_id(&prefix) })
}

/// The installed program is chosen: the game now starts it. Optionally a better umu id (from the GOG product id).
#[tauri::command(async)]
pub fn proton_finish(app: Shared, id: String, exe: String, game_id: Option<String>, store: Option<String>) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let path = PathBuf::from(exe.trim().trim_matches('"'));
    if !path.is_file() { return Err(format!("{} was not found", path.display())) }
    let mut list = customs(&a);
    let key = id.strip_prefix("native:custom:").ok_or("This game was not added by hand")?.to_string();
    let c = list.iter_mut().find(|c| c.key == key).ok_or("unknown game")?;
    c.exe = path.to_string_lossy().into();
    let g = crate::custom_game(c);
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    a.store.upsert_game(&g).map_err(err)?;
    let mut cfg = load_cfg(&a, &id);
    cfg.installer.clear();
    if let Some(i) = game_id.filter(|i| valid_game_id(i)) { cfg.game_id = i; cfg.store = store.unwrap_or_default() }
    save_cfg(&a, &id, &cfg)
}

#[derive(Serialize)]
pub struct PrefixInfo { pub path: String, pub exists: bool }

#[tauri::command(async)]
pub fn proton_prefix(h: tauri::AppHandle, id: String) -> Result<PrefixInfo, String> {
    let p = prefix_dir(&data_dir(&h)?.join("prefixes"), &id);
    Ok(PrefixInfo { exists: p.is_dir(), path: p.to_string_lossy().into() })
}

#[tauri::command(async)]
pub fn proton_open_prefix(h: tauri::AppHandle, id: String) -> Result<(), String> {
    let p = prefix_dir(&data_dir(&h)?.join("prefixes"), &id);
    if !p.is_dir() { return Err("This game has no prefix yet. It is created at the first start.".into()) }
    std::process::Command::new(if cfg!(windows) { "explorer" } else { "xdg-open" }).arg(p).spawn().map(|_| ()).map_err(err)
}

/// Moves the game's prefix (its Windows folder, with its Windows settings, and the saves that may be inside)
/// aside under a dated name. Nothing is deleted. Returns where it went. The screen asks first.
#[tauri::command(async)]
pub fn proton_reset_prefix(app: Shared, h: tauri::AppHandle, id: String) -> Result<String, String> {
    crate::tricks::reset_prefix(&app, &h, &id)
}

/// Runs the game's typed winetricks verbs in its prefix (advanced), with progress like the components sheet.
#[tauri::command(async)]
pub fn proton_winetricks(app: Shared, h: tauri::AppHandle, id: String) -> Result<(), String> {
    let verbs = { let a = app.lock().map_err(err)?; load_cfg(&a, &id).winetricks };
    let list = crate::tricks::verb_list(&verbs).ok_or("Enter winetricks verbs first, for example vcrun2022 d3dx9")?;
    crate::tricks::start_verbs(&app, &h, &id, &list)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tools() -> Tools { Tools { umu: PathBuf::from("/usr/bin/umu-run"), mangohud: true, gamemode: Some(PathBuf::from("/usr/bin/gamemoderun")) } }
    fn env_of(s: &LaunchSpec, k: &str) -> Option<String> { s.env.iter().rev().find(|(e, _)| e == k).map(|(_, v)| v.clone()) }
    fn spec() -> LaunchSpec { LaunchSpec { program: PathBuf::from("/g/Game/Game.exe"), args: vec!["-a".into()], ..Default::default() } }

    #[test]
    fn the_prefix_is_per_game_under_prefixes_with_a_safe_name() {
        assert_eq!(prefix_dir(Path::new("/data/prefixes"), "native:custom:my game-1"), PathBuf::from("/data/prefixes/native_custom_my_game-1"));
        assert_ne!(prefix_dir(Path::new("/p"), "a:1"), prefix_dir(Path::new("/p"), "a:2"));
    }

    #[test]
    fn default_command_is_umu_run_with_prefix_default_id_and_the_best_proton() {
        let det = vec![PathBuf::from("/h/compatibilitytools.d/GE-Proton10-3")];
        let s = build(spec(), Path::new("/p/x"), &Cfg::default(), &det, &tools(), None);
        assert_eq!(s.program, PathBuf::from("/usr/bin/umu-run"));
        assert_eq!(s.args, vec!["/g/Game/Game.exe", "-a"]);
        assert_eq!(s.cwd, Some(PathBuf::from("/g/Game")));
        assert_eq!(env_of(&s, "WINEPREFIX").as_deref(), Some("/p/x"));
        assert_eq!(env_of(&s, "GAMEID").as_deref(), Some("umu-default"));
        assert_eq!(env_of(&s, "PROTONPATH").as_deref(), Some("/h/compatibilitytools.d/GE-Proton10-3"));
        assert_eq!(env_of(&s, "STORE"), None);
        assert_eq!(env_of(&s, "PROTON_USE_WINED3D"), None);
    }

    #[test]
    fn settings_become_env_args_and_a_gamemode_wrapper() {
        let cfg = Cfg { proton: "GE-Proton".into(), dxvk: false, fsr: true, mangohud: true, gamemode: true, game_id: "umu-1234".into(), store: "gog".into(), env: "FOO=bar\nbad name=1\n9X=1\nGAMEID=umu-9\n".into(), args: "-windowed \"-name x\"".into(), lang_env: true, ..Default::default() };
        let s = build(spec(), Path::new("/p/x"), &cfg, &[], &tools(), Some("de_DE.UTF-8"));
        assert_eq!(s.program, PathBuf::from("/usr/bin/gamemoderun"));
        assert_eq!(s.args[0], "/usr/bin/umu-run");
        assert_eq!(&s.args[1..], ["/g/Game/Game.exe", "-a", "-windowed", "-name x"]);
        assert_eq!(env_of(&s, "PROTONPATH").as_deref(), Some("GE-Proton"));
        assert_eq!(env_of(&s, "STORE").as_deref(), Some("gog"));
        assert_eq!(env_of(&s, "PROTON_USE_WINED3D").as_deref(), Some("1"));
        assert_eq!(env_of(&s, "WINE_FULLSCREEN_FSR").as_deref(), Some("1"));
        assert_eq!(env_of(&s, "MANGOHUD").as_deref(), Some("1"));
        assert_eq!(env_of(&s, "LANG").as_deref(), Some("de_DE.UTF-8"));
        assert_eq!(env_of(&s, "LC_ALL").as_deref(), Some("de_DE.UTF-8"));
        assert_eq!(env_of(&s, "FOO").as_deref(), Some("bar"));
        // the person's own variable wins over Obsydyn's, bad names are dropped
        assert_eq!(env_of(&s, "GAMEID").as_deref(), Some("umu-9"));
        assert!(env_of(&s, "bad name").is_none() && env_of(&s, "9X").is_none());
        // tools that are not installed are not used
        let none = Tools { umu: PathBuf::from("/u/umu-run"), mangohud: false, gamemode: None };
        let s = build(spec(), Path::new("/p/x"), &cfg, &[], &none, None);
        assert_eq!(s.program, PathBuf::from("/u/umu-run"));
        assert_eq!(env_of(&s, "MANGOHUD"), None);
        assert_eq!(env_of(&s, "LANG"), None);
    }

    #[test]
    fn the_switches_set_only_what_proton_documents() {
        let p = Path::new("/p/x");
        assert!(tweak_env(p, &Cfg::default()).is_empty());
        let c = Cfg { dxvk: false, sync: "none".into(), wayland: true, hdr: true, laa: true, log: true, dll: "dinput8 version.dll bad;name".into(), ..Default::default() };
        let e = tweak_env(p, &c);
        let get = |k: &str| e.iter().find(|(x, _)| x == k).map(|(_, v)| v.as_str());
        assert_eq!(get("PROTON_USE_WINED3D"), Some("1"));
        assert_eq!((get("PROTON_NO_ESYNC"), get("PROTON_NO_FSYNC"), get("PROTON_NO_NTSYNC")), (Some("1"), Some("1"), Some("1")));
        assert_eq!((get("PROTON_ENABLE_WAYLAND"), get("PROTON_ENABLE_HDR"), get("PROTON_FORCE_LARGE_ADDRESS_AWARE")), (Some("1"), Some("1"), Some("1")));
        assert_eq!((get("PROTON_LOG"), get("PROTON_LOG_DIR")), (Some("1"), Some("/p/x")));
        assert_eq!(get("WINEDLLOVERRIDES"), Some("dinput8=n,b;version=n,b;bad=n,b;name=n,b"));
        let only = tweak_env(p, &Cfg { sync: "nofsync".into(), ..Default::default() });
        assert_eq!(only, vec![("PROTON_NO_FSYNC".to_string(), "1".to_string())]);
        // reaches the game's command, and the person's own variable still wins
        let s = build(spec(), p, &Cfg { dll: "winmm".into(), env: "WINEDLLOVERRIDES=winmm=n".into(), ..Default::default() }, &[], &tools(), None);
        assert_eq!(env_of(&s, "WINEDLLOVERRIDES").as_deref(), Some("winmm=n"));
        let s = build(spec(), p, &Cfg { dll: "winmm".into(), ..Default::default() }, &[], &tools(), None);
        assert_eq!(env_of(&s, "WINEDLLOVERRIDES").as_deref(), Some("winmm=n,b"));
    }

    #[test]
    fn proton_choices_resolve() {
        let det = vec![PathBuf::from("/c/GE-Proton10-3"), PathBuf::from("/c/Proton 9.0")];
        assert_eq!(proton_path("", &det).as_deref(), Some("/c/GE-Proton10-3"));
        assert_eq!(proton_path("", &[]), None);
        assert_eq!(proton_path("GE-Proton", &det).as_deref(), Some("GE-Proton"));
        assert_eq!(proton_path("Proton 9.0", &det).as_deref(), Some("/c/Proton 9.0"));
        assert_eq!(proton_path("/x/y", &det).as_deref(), Some("/x/y"));
        assert_eq!(proton_path("GE-Proton9-1", &det).as_deref(), Some("GE-Proton9-1"));
        assert!(valid_game_id("umu-1234") && valid_game_id("umu-dauntless") && !valid_game_id("1234") && !valid_game_id("umu-") && !valid_game_id("umu-a b"));
    }

    #[test]
    fn installers_run_through_umu_without_helpers_and_msi_through_msiexec() {
        let cfg = Cfg { mangohud: true, gamemode: true, args: "-x".into(), ..Default::default() };
        let s = installer_spec(Path::new("/d/setup_game_1.0_(123).exe"), Path::new("/p/x"), &cfg, &[], &tools());
        assert_eq!(s.program, PathBuf::from("/usr/bin/umu-run"));
        assert_eq!(s.args, vec!["/d/setup_game_1.0_(123).exe"]);
        assert_eq!(env_of(&s, "MANGOHUD"), None);
        let m = installer_spec(Path::new("/d/app.msi"), Path::new("/p/x"), &cfg, &[], &tools());
        assert_eq!(m.args, vec!["msiexec", "/i", "/d/app.msi"]);
        let w = winetricks_spec("vcrun2022 d3dx9", Path::new("/p/x"), &cfg, &[], &tools()).unwrap();
        assert_eq!(w.args, vec!["winetricks", "-q", "vcrun2022", "d3dx9"]);
        assert_eq!(env_of(&w, "WINEPREFIX").as_deref(), Some("/p/x"));
        assert!(winetricks_spec("vcrun2022; rm -rf", Path::new("/p"), &cfg, &[], &tools()).is_none());
        assert!(winetricks_spec("--self-update", Path::new("/p"), &cfg, &[], &tools()).is_none());
        assert!(winetricks_spec("  ", Path::new("/p"), &cfg, &[], &tools()).is_none());
    }

    #[test]
    fn installers_are_recognised_by_their_names() {
        let gog = installer_info(Path::new("/d/setup_the_witcher_3_wild_hunt_4.04_(28192).exe")).unwrap();
        assert_eq!((gog.kind.as_str(), gog.title.as_str()), ("gog", "The Witcher 3 Wild Hunt"));
        assert_eq!(installer_info(Path::new("/d/setup_hades_1.38_(64bit)_(50229).exe")).unwrap().title, "Hades");
        assert_eq!(installer_info(Path::new("/d/setup.exe")).unwrap().kind, "setup");
        assert_eq!(installer_info(Path::new("/d/Celeste_Setup.exe")).unwrap().title, "Celeste");
        assert_eq!(installer_info(Path::new("/d/app.MSI")).unwrap().kind, "msi");
        assert!(installer_info(Path::new("/d/Celeste.exe")).is_none());
        assert!(installer_info(Path::new("/d/readme.txt")).is_none());
    }

    #[test]
    fn a_folder_with_an_installer_is_found_and_gog_comes_first() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("setup.exe"), "MZ").unwrap();
        std::fs::write(t.path().join("setup_game_1.0_(1).exe"), "MZ").unwrap();
        std::fs::write(t.path().join("setup_game_1.0_(1)-1.bin"), "x").unwrap();
        assert_eq!(find_installer(t.path()).unwrap().kind, "gog");
        let e = tempfile::tempdir().unwrap();
        std::fs::write(e.path().join("Game.exe"), "MZ").unwrap();
        assert!(find_installer(e.path()).is_none());
    }

    #[test]
    fn the_installed_program_is_proposed_from_the_prefix() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("pfx/drive_c/GOG Games/Cool Game");
        std::fs::create_dir_all(g.join("bin")).unwrap();
        std::fs::write(g.join("goggame-1207658883.info"), r#"{"gameId":"1207658883","playTasks":[{"isPrimary":true,"path":"BIN\\coolgame.exe","category":"game"}]}"#).unwrap();
        std::fs::write(g.join("bin/coolgame.exe"), vec![0u8; 300_000]).unwrap();
        std::fs::write(g.join("unins000.exe"), vec![0u8; 400_000]).unwrap();
        std::fs::write(g.join("Other.exe"), vec![0u8; 900_000]).unwrap();
        let pf = t.path().join("pfx/drive_c/Program Files/Microsoft/x");
        std::fs::create_dir_all(&pf).unwrap();
        std::fs::write(pf.join("junk.exe"), vec![0u8; 900_000]).unwrap();
        let c = candidates(t.path());
        assert!(c[0].exe.replace('\\', "/").to_lowercase().ends_with("bin/coolgame.exe"), "{c:?}");
        assert_eq!(c[0].score, 100);
        assert!(c.iter().any(|x| x.name == "Other.exe"));
        assert!(!c.iter().any(|x| x.name.contains("unins") || x.name == "junk.exe"), "{c:?}");
        assert_eq!(installed_gog_id(t.path()).as_deref(), Some("1207658883"));
    }

    const CSV: &str = "TITLE,STORE,CODENAME,UMU_ID,COMMON ACRONYM (Optional),NOTE (Optional),EXE_STRINGS (Optional)\nAge of Wonders,gog,1207658883,umu-61500,aow,,\nAge of Wonders,humble,ageofwonders,umu-61500,aow,,\n\"Hades, Special\",egs,Cat,umu-1145360,,\"a \"\"note\"\"\",\nDark and Darker,none,none,umu-2016590,dad,Standalone,\nBroken,gog,1,notanid,,,\n";

    #[test]
    fn the_database_is_read_and_games_are_found_by_store_id_then_title() {
        let rows = parse_db(CSV);
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[2].title, "Hades, Special");
        let f = lookup(&rows, "Whatever", Some("1207658883")).unwrap();
        assert_eq!((f.umu_id.as_str(), f.store.as_str(), f.by.as_str()), ("umu-61500", "gog", "store id"));
        let f = lookup(&rows, "AGE of wonders!", None).unwrap();
        assert_eq!((f.store.as_str(), f.by.as_str()), ("gog", "title"));
        // a standalone game has no store
        assert_eq!(lookup(&rows, "Dark and Darker", None).unwrap().store, "");
        assert!(lookup(&rows, "Unknown Game", Some("5")).is_none());
        assert!(lookup(&rows, "ab", None).is_none());
    }

    #[test]
    fn install_help_names_the_right_command_per_system() {
        assert!(install_hint("ID=bazzite\nID_LIKE=\"fedora\"").contains("Bazzite includes"));
        assert!(install_hint("ID=arch").contains("pacman -S umu-launcher"));
        assert!(install_hint("ID=nobara\nID_LIKE=\"rhel centos fedora\"").contains("dnf install umu-launcher"));
        assert!(install_hint("ID=debian").contains("github.com/Open-Wine-Components/umu-launcher"));
    }

    #[test]
    fn settings_json_has_safe_defaults() {
        let c = parse_cfg(None);
        assert!(c.dxvk && !c.fsr && !c.managed);
        assert!(parse_cfg(Some("{\"fsr\":true}")).dxvk);
        assert!(parse_cfg(Some("garbage")).dxvk);
        assert_eq!(locale_for("de"), Some("de_DE.UTF-8"));
        assert_eq!(locale_for("xx"), None);
    }
}
