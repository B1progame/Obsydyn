//! Running programs on the host. Inside a Flatpak, Obsydyn itself is sandboxed: games, system
//! tools and launchers live outside it, so they are started through `flatpak-spawn --host`.

use std::ffi::OsStr;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

/// True when Obsydyn runs as a Flatpak.
pub fn in_flatpak() -> bool {
    cfg!(target_os = "linux") && Path::new("/.flatpak-info").exists()
}

/// Whether this process sees `p` as the host does. A Flatpak has its own system folders, so a missing file
/// there says nothing about the PC.
pub fn visible_here(p: &Path) -> bool {
    !in_flatpak() || shared_with_host(p)
}

fn shared_with_host(p: &Path) -> bool {
    const OWN: [&str; 13] = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc", "/app", "/dev", "/proc", "/sys", "/tmp", "/boot"];
    !OWN.iter().any(|d| p.starts_with(d))
        && (!p.starts_with("/run") || p.starts_with("/run/media"))
        // of /var only what /home and /mnt lead to on an atomic system
        && (!p.starts_with("/var") || p.starts_with("/var/home") || p.starts_with("/var/mnt"))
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

/// Finds a screen the host's programs can use. Programs started from a Flatpak get the environment of Flatpak's
/// helper service, which may not know the screen (game mode) or still hold the one of an earlier sign-in; then no game
/// can open a window. Checked in turn: the helper's own, the user's session, the desktop's programs, the sockets.
/// Prints nothing when the helper's own is fine, else one `NAME=value` line each. Only these three names are read.
const SCREEN_SH: &str = r#"
R="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
use() {
  d=$(printf '%s\n' "$1" | sed -n 's/^DISPLAY=//p' | head -n1); w=$(printf '%s\n' "$1" | sed -n 's/^WAYLAND_DISPLAY=//p' | head -n1); x=$(printf '%s\n' "$1" | sed -n 's/^XAUTHORITY=//p' | head -n1)
  n=${d##*:}; n=${n%%.*}
  [ -n "$d" ] && [ -S "/tmp/.X11-unix/X$n" ] || return 1
  [ -z "$x" ] || [ -r "$x" ] || return 1
  [ -n "$w" ] && [ -S "$R/$w" ] || w=
  a=; [ -n "$x" ] || a=$(ls -t "$R"/xauth_* 2>/dev/null | head -n1)
  [ "$2" = own ] && [ -z "$a" ] && exit 0
  x=${x:-$a}
  echo "DISPLAY=$d"; [ -n "$w" ] && echo "WAYLAND_DISPLAY=$w"; [ -n "$x" ] && echo "XAUTHORITY=$x"; exit 0
}
G='^(DISPLAY|WAYLAND_DISPLAY|XAUTHORITY)='
use "$(env | grep -E "$G")" own
use "$(systemctl --user show-environment 2>/dev/null | grep -E "$G")"
for p in $(pgrep -u "$(id -u)" -x 'gamescope-wl|plasmashell|kwin_wayland|ksmserver|gnome-shell|cinnamon|xfce4-session|sway|Hyprland|steam|openbox' 2>/dev/null); do
  use "$(tr '\0' '\n' < "/proc/$p/environ" 2>/dev/null | grep -E "$G")"
done
x=$(ls -t "$R"/xauth_* "$R"/.mutter-Xwaylandauth.* "$HOME/.Xauthority" 2>/dev/null | head -n1)
w=$(cd "$R" 2>/dev/null && ls -d wayland-? 2>/dev/null | head -n1)
for s in /tmp/.X11-unix/X*; do use "DISPLAY=:${s##*/X}
WAYLAND_DISPLAY=$w
XAUTHORITY=$x"; done
exit 0
"#;

/// What to add so that a program started on the host finds the screen; empty outside a Flatpak and when nothing is missing.
/// An answer is kept for a few seconds, so that a start can ask before it takes any lock; a new sign-in takes longer.
pub fn screen_env() -> Vec<(String, String)> {
    if !in_flatpak() { return Vec::new() }
    static LAST: std::sync::Mutex<Option<(Instant, Vec<(String, String)>)>> = std::sync::Mutex::new(None);
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, v)) = last.as_ref().filter(|(at, _)| at.elapsed() < Duration::from_secs(15)) { return v.clone() }
    let out = command("sh").args(["-c", SCREEN_SH]).stdin(std::process::Stdio::null()).stderr(std::process::Stdio::null()).output();
    match out {
        Ok(o) if o.status.success() => { let v = parse_screen(&String::from_utf8_lossy(&o.stdout)); *last = Some((Instant::now(), v.clone())); v }
        _ => Vec::new(),
    }
}

fn parse_screen(text: &str) -> Vec<(String, String)> {
    text.lines().filter_map(|l| l.split_once('=')).filter(|(k, v)| ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY"].contains(k) && !v.is_empty())
        .map(|(k, v)| (k.to_string(), v.to_string())).collect()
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
    fn the_sandbox_own_folders_say_nothing_about_the_pc() {
        for p in ["/home/player/Games/x.exe", "/run/media/player/SD/x.exe", "/var/mnt/games/x"] { assert!(shared_with_host(Path::new(p)), "{p}") }
        for p in ["/usr/bin/umu-run", "/var/games/x.exe", "/tmp/x", "/run/user/1000/x"] { assert!(!shared_with_host(Path::new(p)), "{p}") }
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
    fn only_the_screen_is_taken_from_the_host() {
        assert_eq!(parse_screen("DISPLAY=:0\nWAYLAND_DISPLAY=\nXAUTHORITY=/run/user/1000/xauth_a=b\nPATH=/x\nnoise\n"),
            vec![("DISPLAY".to_string(), ":0".to_string()), ("XAUTHORITY".into(), "/run/user/1000/xauth_a=b".into())]);
        if !in_flatpak() { assert!(screen_env().is_empty()) }
    }

    /// The script itself, with a made-up screen: the helper's own values are kept when they work, a dead one is replaced.
    #[cfg(target_os = "linux")]
    #[test]
    fn the_host_script_is_valid_shell() {
        let o = Command::new("sh").args(["-n", "-c", SCREEN_SH]).output().unwrap();
        assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
        let o = Command::new("sh").args(["-c", SCREEN_SH]).env("DISPLAY", ":987").env_remove("XAUTHORITY").output().unwrap();
        assert!(o.status.success());
        assert!(!String::from_utf8_lossy(&o.stdout).contains(":987"));
    }

    #[test]
    fn outside_flatpak_runs_the_program_itself() {
        if in_flatpak() { return }
        let c = command_in("prog", ["a"], None, &[("K".into(), "V".into())]);
        assert_eq!(c.get_program(), "prog");
        assert_eq!(c.get_args().collect::<Vec<_>>(), ["a"]);
    }
}
