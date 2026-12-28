//! Running programs on the host. Inside a Flatpak, Obsydyn itself is sandboxed: games, system
//! tools and launchers live outside it, so they are started through `flatpak-spawn --host`.

use std::ffi::OsStr;
use std::path::Path;
use std::process::Command;

/// True when Obsydyn runs as a Flatpak.
pub fn in_flatpak() -> bool {
    cfg!(target_os = "linux") && Path::new("/.flatpak-info").exists()
}

/// A command for a host program, with its working folder and extra environment.
pub fn command_in<S: AsRef<OsStr>>(program: impl AsRef<OsStr>, args: impl IntoIterator<Item = S>, cwd: Option<&Path>, env: &[(String, String)]) -> Command {
    if in_flatpak() {
        let mut c = Command::new("flatpak-spawn");
        c.arg("--host");
        if let Some(d) = cwd { c.arg(format!("--directory={}", d.display())); }
        for (k, v) in env { c.arg(format!("--env={k}={v}")); }
        c.arg(program).args(args);
        return c;
    }
    #[cfg(windows)]
    {
        // A store link ("explorer.exe <uri>") is opened through the URL handler with no console window, so no File Explorer window can appear.
        let args: Vec<std::ffi::OsString> = args.into_iter().map(|a| a.as_ref().to_os_string()).collect();
        if is_link_open(program.as_ref(), &args) {
            use std::os::windows::process::CommandExt;
            let mut c = Command::new("rundll32.exe");
            c.arg("url.dll,FileProtocolHandler").args(&args).creation_flags(0x0800_0000);
            if let Some(d) = cwd { c.current_dir(d); }
            for (k, v) in env { c.env(k, v); }
            return c;
        }
        let mut c = Command::new(program);
        c.args(&args);
        if let Some(d) = cwd { c.current_dir(d); }
        for (k, v) in env { c.env(k, v); }
        return c;
    }
    #[cfg(not(windows))]
    {
        let mut c = Command::new(program);
        c.args(args);
        if let Some(d) = cwd { c.current_dir(d); }
        for (k, v) in env { c.env(k, v); }
        c
    }
}

/// True for `explorer.exe <store link>` (steam://, shell:AppsFolder\..., com.epicgames.launcher://): the marker the launch specs use for a link.
pub fn is_link_open(program: &OsStr, args: &[std::ffi::OsString]) -> bool {
    let p = program.to_string_lossy().to_ascii_lowercase();
    let is_explorer = p == "explorer.exe" || p == "explorer";
    is_explorer && args.len() == 1 && { let a = args[0].to_string_lossy().to_ascii_lowercase(); a.contains("://") || a.starts_with("shell:") }
}

/// A command for a host program.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    command_in(program, std::iter::empty::<&str>(), None, &[])
}

/// Whether a program with one of these file names runs on this PC; letter case does not matter.
/// A Flatpak sees only its own processes, so there the host is asked.
pub fn program_running(names: &[&str]) -> bool {
    if in_flatpak() {
        return command("pgrep").args(["-i", "-x", "--", &pgrep_pattern(names)]).output().is_ok_and(|o| o.status.success());
    }
    let Ok(mut s) = sysinfo::System::new() else { return false };
    s.refresh_processes_specifics(sysinfo::ProcessesToUpdate::All, true, sysinfo::ProcessRefreshKind::nothing());
    let want: Vec<String> = names.iter().map(|n| n.to_lowercase()).collect();
    let found = s.processes().values().any(|p| want.contains(&p.name().to_string_lossy().to_lowercase()));
    found
}

/// The expression for `pgrep -x`. Linux keeps only the first 15 bytes of a program's name (also of a
/// Windows program under Wine, "LongGameName.exe"), and pgrep reads a regular expression.
fn pgrep_pattern(names: &[&str]) -> String {
    let one = |name: &&str| {
        let mut end = name.len().min(15);
        while !name.is_char_boundary(end) { end -= 1 }
        name[..end].chars().flat_map(|c| "\\.^$*+?()[]{}|".contains(c).then_some('\\').into_iter().chain([c])).collect::<String>()
    };
    names.iter().map(one).collect::<Vec<_>>().join("|")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn store_links_are_told_from_folders() {
        let a = |s: &str| vec![std::ffi::OsString::from(s)];
        assert!(is_link_open("explorer.exe".as_ref(), &a("steam://launch/1/x")));
        assert!(is_link_open("explorer.exe".as_ref(), &a("shell:AppsFolder\\X!App")));
        assert!(!is_link_open("explorer".as_ref(), &a("C:\\Users\\me\\Pictures")));
        assert!(!is_link_open("steam".as_ref(), &a("steam://x")));
    }

    #[test]
    fn pgrep_gets_the_name_as_linux_keeps_it() {
        assert_eq!(pgrep_pattern(&["steam"]), "steam");
        assert_eq!(pgrep_pattern(&["steam.exe", "steam"]), r"steam\.exe|steam");
        assert_eq!(pgrep_pattern(&["LongGameName-Win64.exe"]), "LongGameName-Wi");
        assert_eq!(pgrep_pattern(&["Game (x86)+.exe"]), r"Game \(x86\)\+\.exe");
        // never cut inside a letter
        assert_eq!(pgrep_pattern(&["abcdefghijklmnöp"]), "abcdefghijklmn");
    }

    #[test]
    fn a_program_that_is_not_there_is_not_running() {
        assert!(!program_running(&["definitely-not-running-obsydyn.exe"]));
    }

    #[test]
    fn outside_flatpak_runs_the_program_itself() {
        if in_flatpak() { return }
        let c = command_in("prog", ["a"], None, &[("K".into(), "V".into())]);
        assert_eq!(c.get_program(), "prog");
        assert_eq!(c.get_args().collect::<Vec<_>>(), ["a"]);
    }
}
