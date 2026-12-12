//! Upscaling: what this PC can use, and what Obsydyn switches on when a game starts.
//! - DLSS (NVIDIA RTX): the game's own option. On Linux Obsydyn turns on what Proton needs for it
//!   (NVAPI) and the newest DLSS version for games it starts itself; on Windows DLSS is chosen in the
//!   game, and the NVIDIA app can push every game to the newest DLSS model.
//! - FSR (any graphics card): on Linux Proton's fullscreen FSR for games Obsydyn starts itself.
//! - Lossless Scaling (Windows, bought on Steam): started together with the game.
use serde::Serialize;
use std::path::PathBuf;

#[derive(Serialize, Default, Clone)]
pub struct Caps { pub gpu: String, pub dlss: bool, pub fsr: bool, pub lossless: bool, pub nvidia_app: bool }

/// The NVIDIA graphics card's name, from the driver's own tool.
fn nvidia() -> Option<String> {
    #[cfg(windows)]
    let exe = PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| "C:/Windows".into())).join("System32").join("nvidia-smi.exe");
    #[cfg(not(windows))]
    let exe = PathBuf::from("nvidia-smi");
    let mut c = std::process::Command::new(exe);
    c.args(["--query-gpu=name", "--format=csv,noheader"]);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let o = c.output().ok().filter(|o| o.status.success())?;
    Some(String::from_utf8_lossy(&o.stdout).lines().next()?.trim().to_string()).filter(|n| !n.is_empty())
}

/// Lossless Scaling's program, in any Steam library.
pub fn lossless() -> Option<PathBuf> {
    crate::sources::steam_libraries().into_iter().map(|l| l.join("common/Lossless Scaling/LosslessScaling.exe")).find(|p| p.is_file())
}

#[cfg(windows)]
fn nvidia_app() -> Option<PathBuf> {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:/Program Files".into());
    [r"NVIDIA Corporation\NVIDIA app\CEF\NVIDIA app.exe", r"NVIDIA Corporation\NVIDIA App\CEF\NVIDIA App.exe"].iter().map(|p| PathBuf::from(&pf).join(p)).find(|p| p.is_file())
}

pub fn caps() -> Caps {
    let gpu = nvidia().unwrap_or_default();
    // DLSS needs an RTX card (the tensor cores)
    let dlss = gpu.to_uppercase().contains("RTX");
    #[cfg(windows)]
    { Caps { dlss, fsr: false, lossless: lossless().is_some(), nvidia_app: nvidia_app().is_some(), gpu } }
    #[cfg(not(windows))]
    { Caps { dlss, fsr: true, lossless: false, nvidia_app: false, gpu } }
}

/// What a game Obsydyn starts itself gets for the chosen upscaler (Linux, through Proton).
pub fn env_for(choice: &str) -> Vec<(String, String)> {
    let kv = |k: &str, v: &str| (k.to_string(), v.to_string());
    if cfg!(windows) { return vec![] }
    match choice {
        "dlss" => vec![kv("PROTON_ENABLE_NVAPI", "1"), kv("DXVK_ENABLE_NVAPI", "1"), kv("PROTON_DLSS_UPGRADE", "1")],
        "fsr" => vec![kv("WINE_FULLSCREEN_FSR", "1"), kv("PROTON_FSR4_UPGRADE", "1")],
        _ => vec![],
    }
}

/// Starts Lossless Scaling next to the game, unless it already runs.
pub fn start_lossless() {
    let Some(exe) = lossless() else { return };
    let Ok(mut s) = sysinfo::System::new() else { return };
    s.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    if s.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case("LosslessScaling.exe")) { return }
    let _ = std::process::Command::new(exe).spawn();
}

/// Opens the NVIDIA app, where DLSS Override sets the newest DLSS model for every game.
pub fn open_nvidia_app() -> Result<(), String> {
    #[cfg(windows)]
    { let p = nvidia_app().ok_or("The NVIDIA app is not installed. It comes from nvidia.com/apps.")?; std::process::Command::new(p).spawn().map(|_| ()).map_err(|e| e.to_string()) }
    #[cfg(not(windows))]
    { Err("The NVIDIA app is only for Windows".into()) }
}

#[cfg(test)]
mod tests {
    #[test]
    fn sets_proton_for_the_chosen_upscaler() {
        if cfg!(windows) { assert!(super::env_for("dlss").is_empty()); return }
        assert!(super::env_for("dlss").iter().any(|(k, _)| k == "PROTON_ENABLE_NVAPI"));
        assert!(super::env_for("off").is_empty());
    }

    #[test]
    #[ignore = "reads this machine"]
    fn prints_caps() { let c = super::caps(); println!("gpu {} dlss {} fsr {} lossless {} nvidia_app {}", c.gpu, c.dlss, c.fsr, c.lossless, c.nvidia_app); }
}
