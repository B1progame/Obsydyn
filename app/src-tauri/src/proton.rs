//! Windows games on Linux without Steam: a game whose program is a Windows .exe starts through
//! umu-launcher (Proton with Steam's runtime, outside Steam) when it is installed, otherwise
//! straight through a Proton that Steam or ProtonUp downloaded, otherwise through Wine. Each game
//! gets its own Windows folder ("prefix") under Obsydyn's data.
use obsydyn_core::run::LaunchSpec;
use std::path::{Path, PathBuf};

pub fn is_windows_program(p: &Path) -> bool {
    p.extension().map(|e| { let e = e.to_string_lossy().to_lowercase(); e == "exe" || e == "bat" || e == "cmd" || e == "msi" }).unwrap_or(false)
}

/// A program on the machine Obsydyn starts games on. Inside the Flatpak that is the host, which the
/// sandbox's own PATH does not show (Bazzite's umu-run, MangoHud and gamescope live there), so it is asked.
/// A tool Obsydyn fetched itself is found last.
pub(crate) fn on_path(name: &str) -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let local = || std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect::<Vec<_>>()).unwrap_or_default().into_iter()
        .chain([home.join(".local/bin"), PathBuf::from("/usr/bin"), PathBuf::from("/usr/local/bin")])
        .map(|d| d.join(name)).find(|f| f.is_file());
    let found = if obsydyn_core::host::in_flatpak() { host_which(name).or_else(|| { let p = home.join(".local/bin").join(name); p.is_file().then_some(p) }) } else { local() };
    found.or_else(|| crate::toolsetup::own_path(name))
}

/// `command -v name` on the host. Only plain program names are asked.
fn host_which(name: &str) -> Option<PathBuf> {
    if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) { return None }
    let o = obsydyn_core::host::command("sh").args(["-c", "command -v -- \"$1\"", "sh", name]).stdin(std::process::Stdio::null()).stderr(std::process::Stdio::null()).output().ok()?;
    let p = String::from_utf8_lossy(&o.stdout).lines().next()?.trim().to_string();
    (o.status.success() && p.starts_with('/')).then(|| PathBuf::from(p))
}

/// Protons on this machine, best first: GE-Proton (newest), Proton Experimental, then Valve's by version.
pub fn protons(steam_roots: &[PathBuf]) -> Vec<PathBuf> {
    let mut ge = Vec::new();
    let mut valve = Vec::new();
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let mut tool_dirs: Vec<PathBuf> = steam_roots.iter().map(|r| r.join("compatibilitytools.d")).collect();
    tool_dirs.push(home.join(".local/share/umu/compatibilitytools"));
    for d in tool_dirs {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            if e.path().join("proton").is_file() { ge.push(e.path()) }
        }
    }
    for r in steam_roots {
        for e in std::fs::read_dir(r.join("steamapps/common")).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n.starts_with("Proton") && e.path().join("proton").is_file() { valve.push(e.path()) }
        }
    }
    let ver = |p: &PathBuf| -> Vec<u32> { p.file_name().map(|n| n.to_string_lossy().split(|c: char| !c.is_ascii_digit()).filter_map(|x| x.parse().ok()).collect()).unwrap_or_default() };
    ge.sort_by_key(|p| std::cmp::Reverse(ver(p)));
    valve.sort_by_key(|p| { let n = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(); (!n.contains("Experimental"), std::cmp::Reverse(ver(p))) });
    ge.into_iter().chain(valve).collect()
}

/// The same game, started through umu, Proton or Wine. `prefixes`: where each game's Windows folder goes.
pub fn wrap(spec: LaunchSpec, game: &str, prefixes: &Path, steam_roots: &[PathBuf]) -> Result<LaunchSpec, String> {
    if cfg!(windows) || !is_windows_program(&spec.program) { return Ok(spec) }
    let prefix = crate::umu::prefix_dir(prefixes, game);
    std::fs::create_dir_all(&prefix).map_err(|e| e.to_string())?;
    let exe = spec.program.to_string_lossy().to_string();
    let cwd = spec.cwd.clone().or_else(|| spec.program.parent().map(|p| p.to_path_buf()));
    let mut env = spec.env.clone();
    let found = protons(steam_roots);
    if let Some(umu) = on_path("umu-run") {
        env.push(("WINEPREFIX".into(), prefix.to_string_lossy().to_string()));
        env.push(("GAMEID".into(), "umu-default".into()));
        // without a Proton here umu fetches its own (UMU-Proton) on the first start
        if let Some(p) = found.first() { env.push(("PROTONPATH".into(), p.to_string_lossy().to_string())) }
        let mut args = vec![exe];
        args.extend(spec.args);
        return Ok(LaunchSpec { program: umu, args, cwd, env, watch: None, learn: false });
    }
    if let Some(p) = found.first() {
        let client = steam_roots.iter().find(|r| r.is_dir()).cloned().unwrap_or_default();
        env.push(("STEAM_COMPAT_DATA_PATH".into(), prefix.to_string_lossy().to_string()));
        env.push(("STEAM_COMPAT_CLIENT_INSTALL_PATH".into(), client.to_string_lossy().to_string()));
        let mut args = vec!["run".into(), exe];
        args.extend(spec.args);
        return Ok(LaunchSpec { program: p.join("proton"), args, cwd, env, watch: None, learn: false });
    }
    if let Some(wine) = on_path("wine") {
        env.push(("WINEPREFIX".into(), prefix.to_string_lossy().to_string()));
        let mut args = vec![exe];
        args.extend(spec.args);
        return Ok(LaunchSpec { program: wine, args, cwd, env, watch: None, learn: false });
    }
    Err("This is a Windows game. To start it without Steam, install umu-launcher (or let Steam download Proton once). Or add it to Steam as a non-Steam game: Obsydyn finds it there too.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn picks_ge_proton_then_experimental_then_newest() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path().to_path_buf();
        for d in ["steamapps/common/Proton 8.0", "steamapps/common/Proton 9.0 (Beta)", "steamapps/common/Proton - Experimental", "compatibilitytools.d/GE-Proton9-20", "compatibilitytools.d/GE-Proton10-3"] {
            std::fs::create_dir_all(r.join(d)).unwrap();
            std::fs::write(r.join(d).join("proton"), "").unwrap();
        }
        let p: Vec<String> = protons(&[r]).iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect();
        assert_eq!(p, vec!["GE-Proton10-3", "GE-Proton9-20", "Proton - Experimental", "Proton 9.0 (Beta)", "Proton 8.0"]);
    }
    #[test]
    fn only_windows_programs_are_wrapped() {
        assert!(is_windows_program(Path::new("/g/Game.EXE")));
        assert!(is_windows_program(Path::new("/g/start.cmd")));
        assert!(!is_windows_program(Path::new("/g/game.x86_64")));
    }
}
