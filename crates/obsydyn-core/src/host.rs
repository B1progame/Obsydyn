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
    let mut c = Command::new(program);
    c.args(args);
    if let Some(d) = cwd { c.current_dir(d); }
    for (k, v) in env { c.env(k, v); }
    c
}

/// A command for a host program.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    command_in(program, std::iter::empty::<&str>(), None, &[])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outside_flatpak_runs_the_program_itself() {
        if in_flatpak() { return }
        let c = command_in("prog", ["a"], None, &[("K".into(), "V".into())]);
        assert_eq!(c.get_program(), "prog");
        assert_eq!(c.get_args().collect::<Vec<_>>(), ["a"]);
    }
}
