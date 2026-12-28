//! Which game a running program is, for the games a folder cannot tell: Minecraft (every launcher runs it
//! with Java), Bedrock and Roblox. Also which folders may stand for a game: a launcher's own window is
//! never play time. Used by the open app (`track_external`) and the background recorder alike.
//!
//! Command lines are only searched for the marks below and then forgotten: they are never kept or logged
//! (a Minecraft command line carries the sign-in token).

use obsydyn_core::model::Game;
use obsydyn_core::run::Proc;
use std::collections::HashMap;
use std::path::PathBuf;

/// Library titles of launchers (lower case): their window is not play.
const VANILLA: [&str; 4] = ["minecraft launcher", "minecraft: java edition", "minecraft java edition", "minecraft"];
const LAUNCHER_TITLES: [&str; 17] = ["minecraft launcher", "modrinth app", "lunar client", "badlion client", "feather client", "feather launcher", "curseforge", "prism launcher", "gdlauncher", "atlauncher", "ftb app", "ftb electron app", "technic launcher", "multimc", "polymc", "bedrock launcher", "riot client"];
/// Programs a library entry may name although they only start the game (a whole folder of the launcher).
const LAUNCHER_PROGRAMS: [&str; 9] = ["riotclientservices", "prismlauncher", "multimc", "polymc", "retroarch", "steam", "moonlight", "steamlink", "flatpak"];

/// A library entry that only stands for a launcher of Minecraft, whose real play is the Java program.
pub fn is_launcher(id: &str, title: &str) -> bool {
    matches!(id, "app:lunar" | "app:badlion" | "app:modrinth" | "app:curseforge" | "app:prism") || LAUNCHER_TITLES[..15].contains(&title.trim().to_lowercase().as_str())
}

/// The folders whose running programs count as playing a game.
pub fn watch_folders(games: &[Game]) -> Vec<(String, PathBuf)> {
    games.iter()
        .filter(|g| g.installed && !g.id.0.starts_with("app:") && !LAUNCHER_TITLES.contains(&g.title.trim().to_lowercase().as_str()))
        .flat_map(|g| {
            let launcher = g.exe.as_ref().filter(|e| !e.is_dir()).and_then(|e| e.file_stem()).is_some_and(|s| LAUNCHER_PROGRAMS.contains(&s.to_string_lossy().to_lowercase().as_str()));
            // a Riot game's entry starts the Riot Client; its own folder is in the client's notes
            let dirs = match g.native_id.as_deref().and_then(|n| n.strip_prefix("riot:")) {
                Some(name) => riot_folder(name).into_iter().collect(),
                None if launcher => Vec::new(),
                None => crate::game_watch_folders(g),
            };
            dirs.into_iter().map(|d| (g.id.0.clone(), d))
        })
        // a drive root or a top-level folder would match every program in it
        .filter(|(_, d)| own_folder(d))
        .collect()
}

/// Whether a folder is deep enough to be one game's own. On Windows also "D:\Name", unless it is a
/// system, user or collecting folder.
fn own_folder(d: &std::path::Path) -> bool {
    const COLLECTING: [&str; 9] = ["games", "spiele", "steam", "steamlibrary", "xboxgames", "epic games", "gog games", "apps", "programs"];
    match d.components().count() {
        0..=2 => false,
        3 if cfg!(windows) => {
            let name = d.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            !COLLECTING.contains(&name.as_str()) && !crate::sharedfolder::shared(d)
        }
        3 => false,
        _ => true,
    }
}

fn riot_folder(name: &str) -> Option<PathBuf> {
    if name.contains(['/', '\\']) || name.contains("..") { return None }
    let base = PathBuf::from(std::env::var_os("PROGRAMDATA")?).join("Riot Games/Metadata").join(name);
    let text = std::fs::read_to_string(base.join(format!("{name}.product_settings.yaml"))).ok()?;
    let path = text.lines().find_map(|l| l.trim().strip_prefix("product_install_full_path:"))?.trim().trim_matches(['"', '\'']).to_string();
    Some(PathBuf::from(path)).filter(|p| p.is_dir())
}

#[derive(Debug, PartialEq)]
pub enum Kind {
    /// Prism or MultiMC with the instance's folder name, when the line says it
    Instance(&'static str, Option<String>),
    /// a launcher of Minecraft Java
    Java(&'static str),
    Bedrock,
    Roblox,
}

/// What one program is. Only a Minecraft client counts: not a server, an installer or a launcher window.
pub fn kind(p: &Proc) -> Option<Kind> {
    let exe = p.exe.as_ref().map(|e| e.to_string_lossy().replace('\\', "/")).unwrap_or_default();
    let line = p.line.clone().unwrap_or_else(|| p.cmd.join(" ")).replace('\\', "/");
    let first = if exe.is_empty() { line.split(" -").next().unwrap_or("").to_string() } else { exe.clone() };
    let name = first.trim_end_matches('"').rsplit('/').next().unwrap_or("").to_lowercase();
    let name = name.trim_end_matches(".exe");
    match name {
        "minecraft.windows" => return Some(Kind::Bedrock),
        "mcpelauncher-client" => return Some(Kind::Bedrock),
        "robloxplayerbeta" => return Some(Kind::Roblox),
        "java" | "javaw" => {}
        _ => return None,
    }
    let text = format!("{exe} {line}");
    let low = text.to_lowercase();
    let wrapper = low.contains("org.prismlauncher.entrypoint") || low.contains("org.multimc.entrypoint");
    if !wrapper && !low.contains("--gamedir") { return None }
    for mark in ["lunarclient", "badlion", ".feather"] {
        if low.contains(mark) { return Some(Kind::Java(match mark { "lunarclient" => "lunar", "badlion" => "badlion", _ => "feather" })) }
    }
    for (mark, who) in [("/prismlauncher/instances/", "prism"), ("/multimc/instances/", "multimc"), ("/polymc/instances/", "multimc")] {
        if let Some(i) = low.find(mark) {
            // the folder name as written (lower-casing never moves these ASCII marks in a normal path)
            let rest = text.get(i + mark.len()..).unwrap_or("");
            let instance = rest.split_once('/').map(|x| x.0.to_string()).filter(|s| !s.is_empty());
            return Some(Kind::Instance(who, instance));
        }
    }
    if wrapper { return Some(Kind::Instance(if low.contains("org.multimc") { "multimc" } else { "prism" }, None)) }
    for (mark, who) in [("modrinthapp", "modrinth"), ("com.modrinth.theseus", "modrinth"), ("curseforge", "curseforge"), ("gdlauncher", "gdlauncher"), (".ftba", "ftb"), ("atlauncher", "atlauncher"), (".technic", "technic")] {
        if low.contains(mark) { return Some(Kind::Java(who)) }
    }
    Some(Kind::Java("vanilla"))
}

/// The library entry for it: (id, title) of every game. None when the library has no such entry.
pub fn game_of(k: &Kind, games: &[(String, String)]) -> Option<String> {
    let id = |want: &str| games.iter().find(|g| g.0 == want).map(|g| g.0.clone());
    let title = |want: &[&str]| want.iter().find_map(|t| games.iter().find(|g| g.1.trim().to_lowercase() == *t)).map(|g| g.0.clone());
    match k {
        Kind::Instance(who, inst) => inst.as_ref().and_then(|i| id(&if *who == "prism" { format!("mcj:{i}") } else { format!("native:multimc-{i}") }))
            .or_else(|| id("app:prism").filter(|_| *who == "prism"))
            .or_else(|| title(if *who == "prism" { &["prism launcher"] } else { &["multimc", "polymc"] })),
        Kind::Java(who) => match *who {
            "lunar" => id("app:lunar").or_else(|| title(&["lunar client"])),
            "badlion" => id("app:badlion").or_else(|| title(&["badlion client"])),
            "feather" => title(&["feather client", "feather launcher", "feather"]),
            "modrinth" => id("app:modrinth").or_else(|| title(&["modrinth app"])),
            "curseforge" => id("app:curseforge").or_else(|| title(&["curseforge"])),
            "gdlauncher" => title(&["gdlauncher"]),
            "ftb" => title(&["ftb app", "ftb electron app"]),
            "atlauncher" => title(&["atlauncher"]),
            "technic" => title(&["technic launcher", "technic"]),
            _ => title(&VANILLA),
        },
        Kind::Bedrock => id("mcb:mcpelauncher").or_else(|| title(&["minecraft for windows", "minecraft bedrock", "minecraft"])),
        Kind::Roblox => title(&["roblox player", "roblox"]),
    }
}

/// Adds what these programs are to what the folders found (game id → start of its oldest program). A program
/// that lies in a game's own folder is that game already and is not counted a second time.
pub fn add(procs: &[Proc], folders: &[(String, PathBuf)], games: &[(String, String)], found: &mut HashMap<String, i64>) {
    for p in procs {
        let Some(k) = kind(p) else { continue };
        let inside = p.exe.as_ref().is_some_and(|e| {
            let e = e.to_string_lossy().replace('\\', "/").to_lowercase();
            folders.iter().any(|(_, d)| e.starts_with(&format!("{}/", d.to_string_lossy().replace('\\', "/").to_lowercase().trim_end_matches('/'))))
        });
        if inside { continue }
        let Some(id) = game_of(&k, games) else { continue };
        let at = found.entry(id).or_insert(p.start);
        if p.start > 0 && (*at == 0 || p.start < *at) { *at = p.start }
    }
}

/// The programs `add` needs: only those with one of the names above are looked at closer.
#[derive(Default)]
pub struct Watcher { sys: Option<sysinfo::System> }

impl Watcher {
    pub fn look(&mut self, folders: &[(String, PathBuf)], games: &[(String, String)], found: &mut HashMap<String, i64>) {
        let procs = self.programs();
        add(&procs, folders, games, found);
    }

    fn programs(&mut self) -> Vec<Proc> {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
        if obsydyn_core::host::in_flatpak() {
            let out = obsydyn_core::host::command("ps").args(["-eo", "pid=,etimes=,args=", "-ww"]).output();
            let text = out.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
            return obsydyn_core::run::parse_ps(&text, obsydyn_core::store::unix_now());
        }
        if self.sys.is_none() { self.sys = sysinfo::System::new().ok() }
        let Some(sys) = self.sys.as_mut() else { return Vec::new() };
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        let wanted: Vec<sysinfo::Pid> = sys.processes().iter().filter(|(_, p)| {
            let n = p.name().to_string_lossy().to_lowercase();
            // Linux cuts process names at 15 letters
            ["java", "javaw", "java.exe", "javaw.exe", "minecraft.windows.exe", "robloxplayerbeta.exe", "mcpelauncher-cl"].contains(&n.as_str())
        }).map(|(pid, _)| *pid).collect();
        if wanted.is_empty() { return Vec::new() }
        sys.refresh_processes_specifics(ProcessesToUpdate::Some(&wanted), true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet).with_cmd(UpdateKind::OnlyIfNotSet));
        wanted.iter().filter_map(|pid| sys.process(*pid)).map(|p| Proc {
            pid: p.pid().as_u32(), start: p.start_time() as i64, exe: p.exe().map(|e| e.to_path_buf()),
            cmd: p.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect(), line: None,
        }).collect()
    }
}

#[cfg(test)]
mod tests {
    #[cfg(windows)]
    #[test]
    fn a_game_right_on_a_drive_is_followed_but_no_drive_or_system_folder() {
        for d in [r"D:\MyGame", r"D:\Games\MyGame"] { assert!(super::own_folder(std::path::Path::new(d)), "{d}") }
        for d in [r"D:\", r"C:\Windows", r"C:\Program Files", r"C:\Program Files (x86)", r"C:\Users", r"D:\Games", r"D:\SteamLibrary"] { assert!(!super::own_folder(std::path::Path::new(d)), "{d}") }
    }

    use super::*;

    fn p(exe: &str, args: &str, start: i64) -> Proc {
        Proc { pid: 1, start, exe: Some(exe.into()), cmd: vec![exe.into(), args.into()], line: None }
    }
    fn library() -> Vec<(String, String)> {
        [("app:lunar", "Lunar Client"), ("app:modrinth", "Modrinth App"), ("app:curseforge", "CurseForge"), ("app:badlion", "Badlion Client"), ("mcj:Sky", "Sky"), ("native:pcapp:mc", "Minecraft Launcher"), ("native:pcapp:rbx", "Roblox Player"), ("xbox:bed", "Minecraft for Windows")]
            .iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }
    fn found(procs: &[Proc]) -> Vec<String> {
        let mut m = HashMap::new();
        add(procs, &[], &library(), &mut m);
        let mut v: Vec<String> = m.into_keys().collect();
        v.sort();
        v
    }

    #[test]
    fn java_belongs_to_the_launcher_that_started_it() {
        let j = |exe: &str, args: &str| found(&[p(exe, args, 5)]);
        assert_eq!(j("C:/Users/x/.lunarclient/jre/bin/javaw.exe", "--gameDir C:/Users/x/AppData/Roaming/.minecraft"), ["app:lunar"]);
        assert_eq!(j("C:/Users/x/AppData/Roaming/ModrinthApp/meta/java/bin/javaw.exe", "--gameDir C:/Users/x/AppData/Roaming/ModrinthApp/profiles/a"), ["app:modrinth"]);
        assert_eq!(j("C:/Program Files/Java/bin/javaw.exe", "--gameDir C:\\Users\\x\\curseforge\\minecraft\\Instances\\P"), ["app:curseforge"]);
        assert_eq!(j("C:/Users/x/AppData/Roaming/Badlion Client/Data/jre/bin/javaw.exe", "--gameDir C:/a"), ["app:badlion"]);
        assert_eq!(j("C:/Users/x/AppData/Roaming/.minecraft/runtime/bin/javaw.exe", "--gameDir C:/Users/x/AppData/Roaming/.minecraft"), ["native:pcapp:mc"]);
        assert_eq!(j("C:/Java/bin/javaw.exe", "-Djava.library.path=C:/Users/x/AppData/Roaming/PrismLauncher/instances/Sky/natives org.prismlauncher.EntryPoint"), ["mcj:Sky"]);
    }

    #[test]
    fn launchers_servers_and_other_java_are_not_play() {
        for x in [p("C:/Users/x/AppData/Local/Programs/Lunar Client/Lunar Client.exe", "", 1),
                  p("C:/Users/x/.lunarclient/jre/bin/javaw.exe", "-jar installer.jar", 1),
                  p("C:/Java/bin/java.exe", "-jar server.jar nogui", 1)] {
            assert!(found(&[x]).is_empty());
        }
    }

    #[test]
    fn bedrock_roblox_and_two_programs_of_one_game() {
        assert_eq!(found(&[p("C:/XboxGames/Minecraft/Content/Minecraft.Windows.exe", "", 1)]), ["xbox:bed"]);
        assert_eq!(found(&[p("C:/Users/x/AppData/Local/Roblox/Versions/v/RobloxPlayerBeta.exe", "", 1)]), ["native:pcapp:rbx"]);
        // in a game's own folder the folder rule counts it already
        let mut m = HashMap::from([("xbox:other".to_string(), 3)]);
        add(&[p("C:/XboxGames/Minecraft/Content/Minecraft.Windows.exe", "", 1)], &[("xbox:other".into(), "C:/XboxGames/Minecraft".into())], &library(), &mut m);
        assert_eq!(m.len(), 1);
        let mut m = HashMap::new();
        add(&[p("C:/x/.lunarclient/jre/javaw.exe", "--gameDir C:/m", 50), p("C:/x/.lunarclient/jre/javaw.exe", "--gameDir C:/m", 20)], &[], &library(), &mut m);
        assert_eq!(m, HashMap::from([("app:lunar".to_string(), 20)]));
        assert!(is_launcher("app:lunar", "") && is_launcher("native:pcapp:mc", "Minecraft Launcher") && !is_launcher("xbox:bed", "Minecraft for Windows"));
    }
}
