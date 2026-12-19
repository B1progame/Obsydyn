//! Where launchers keep their data, besides the folder the program is installed in: worlds, mods, instances,
//! caches. One table for Windows, Linux and Flatpak. Only plain settings files are read (folders the launcher was
//! told to use); account and token files are never opened. Paths that do not exist are left out.
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind { Program, Worlds, Mods, Instances, Saves, Workshop, Cache, Data }

impl Kind {
    pub fn key(self) -> &'static str {
        match self { Kind::Program => "program", Kind::Worlds => "worlds", Kind::Mods => "mods", Kind::Instances => "instances", Kind::Saves => "saves", Kind::Workshop => "workshop", Kind::Cache => "cache", Kind::Data => "data" }
    }
}

#[derive(Clone, Debug)]
pub struct Place {
    pub kind: Kind, pub label: String, pub path: PathBuf,
    /// every folder inside is listed on its own (one Minecraft instance or world each)
    pub children: bool,
}

/// The folders a launcher can live in, so tests can use a temporary folder instead of the real profile.
#[derive(Clone, Debug)]
pub struct Env { pub home: PathBuf, pub roaming: PathBuf, pub local: PathBuf, pub windows: bool }

impl Env {
    pub fn real() -> Env {
        let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_default();
        let var = |k: &str, or: PathBuf| std::env::var_os(k).map(PathBuf::from).unwrap_or(or);
        Env { roaming: var("APPDATA", home.join("AppData/Roaming")), local: var("LOCALAPPDATA", home.join("AppData/Local")), home, windows: cfg!(windows) }
    }
    pub fn under(root: &Path, windows: bool) -> Env {
        Env { home: root.to_path_buf(), roaming: root.join("AppData/Roaming"), local: root.join("AppData/Local"), windows }
    }
    fn share(&self) -> PathBuf { self.home.join(".local/share") }
    fn flatpak(&self, id: &str) -> PathBuf { self.home.join(".var/app").join(id) }
}

/// Which launcher family a game belongs to: by what Obsydyn calls its source, then by its name.
pub fn family(title: &str, source_key: &str) -> Option<&'static str> {
    let t = title.to_lowercase();
    let has = |s: &str| t.contains(s);
    Some(if source_key == "mcb" || has("bedrock") { "bedrock" }
    else if has("modrinth") { "modrinth" } else if has("prism") { "prism" } else if has("multimc") { "multimc" }
    else if has("curseforge") { "curseforge" } else if has("atlauncher") { "atlauncher" } else if has("lunar") { "lunar" }
    else if has("badlion") { "badlion" } else if has("heroic") { "heroic" } else if has("roblox") { "roblox" }
    else if t == "osu!" || t == "osu" || t.starts_with("osu!") || t == "osu!lazer" { "osu" }
    else if has("vortex") { "vortex" } else if has("mod organizer") { "mo2" }
    else if source_key == "mcj" || t == "minecraft" || t == "minecraft launcher" || t.starts_with("minecraft java") { "minecraft" }
    else { return None })
}

/// `key=value` or `key = value` from a plain settings file.
pub fn ini_value(text: &str, key: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let (k, v) = l.split_once('=')?;
        (k.trim().eq_ignore_ascii_case(key)).then(|| v.trim().trim_matches('"').to_string()).filter(|v| !v.is_empty())
    })
}

fn read_small(p: &Path) -> Option<String> {
    let m = std::fs::metadata(p).ok()?;
    if m.len() > 1 << 20 { return None }
    std::fs::read_to_string(p).ok()
}

/// A folder name that is shown for a subfolder: the instance's own name when its plain `instance.cfg` has one.
pub fn child_name(dir: &Path) -> String {
    let own = dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    // Prism/MultiMC: instance.cfg name=; Bedrock worlds: levelname.txt
    read_small(&dir.join("instance.cfg")).and_then(|t| ini_value(&t, "name"))
        .or_else(|| read_small(&dir.join("levelname.txt")).and_then(|t| t.lines().next().map(|l| l.trim().to_string())))
        .filter(|n| !n.is_empty() && n.chars().count() < 80).unwrap_or(own)
}

/// Subfolders of a `children` place, biggest list first capped, as (name, path).
pub fn children(p: &Place) -> Vec<(String, PathBuf)> {
    let mut v: Vec<(String, PathBuf)> = std::fs::read_dir(&p.path).into_iter().flatten().flatten()
        .filter(|e| e.file_type().map(|t| t.is_dir() && !t.is_symlink()).unwrap_or(false))
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.') && !e.file_name().to_string_lossy().starts_with('_'))
        .map(|e| (child_name(&e.path()), e.path())).collect();
    v.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
    v.truncate(200);
    v
}

fn place(kind: Kind, label: &str, path: PathBuf, children: bool) -> Place { Place { kind, label: label.to_string(), path, children } }

/// A configured folder: absolute as is, relative to the launcher's own folder.
fn configured(base: &Path, value: &str) -> PathBuf {
    let p = PathBuf::from(value);
    if p.is_absolute() { p } else { base.join(p) }
}

/// The data places of one launcher family that exist on this PC.
pub fn places(family: &str, e: &Env) -> Vec<Place> {
    let mut v: Vec<Place> = vec![];
    let mut data = |path: PathBuf, label: &str| v.push(place(Kind::Data, label, path, false));
    let mut out: Vec<Place> = vec![];
    match family {
        "minecraft" => {
            let roots = [e.roaming.join(".minecraft"), e.home.join(".minecraft"), e.flatpak("com.mojang.Minecraft").join(".minecraft")];
            for r in roots.iter().filter(|r| r.is_dir()) {
                data(r.clone(), "Game files and launcher data");
                out.push(place(Kind::Worlds, "Worlds", r.join("saves"), true));
                out.push(place(Kind::Mods, "Mods", r.join("mods"), false));
                out.push(place(Kind::Data, "Shader packs", r.join("shaderpacks"), false));
            }
        }
        "bedrock" => {
            for r in [e.roaming.join("Minecraft Bedrock"), e.roaming.join(".minecraft_bedrock"), e.local.join("Packages/Microsoft.MinecraftUWP_8wekyb3d8bbwe"), e.share().join("mcpelauncher"), e.flatpak("io.mrarm.mcpelauncher").join("data/mcpelauncher")].iter().filter(|r| r.is_dir()) {
                data(r.clone(), if r.ends_with("Microsoft.MinecraftUWP_8wekyb3d8bbwe") { "Game package (worlds, packs)" } else { "Game files and launcher data" });
                // worlds: <root>/[Users/<name>/]games/com.mojang/minecraftWorlds
                let mut worlds = vec![r.join("games/com.mojang/minecraftWorlds"), r.join("LocalState/games/com.mojang/minecraftWorlds")];
                for u in std::fs::read_dir(r.join("Users")).into_iter().flatten().flatten() { worlds.push(u.path().join("games/com.mojang/minecraftWorlds")) }
                for w in worlds { out.push(place(Kind::Worlds, "Worlds", w, true)) }
            }
        }
        "modrinth" => {
            for r in [e.roaming.join("ModrinthApp"), e.roaming.join("com.modrinth.theseus"), e.share().join("ModrinthApp"), e.flatpak("com.modrinth.ModrinthApp").join("data/ModrinthApp")].iter().filter(|r| r.is_dir()) {
                data(r.clone(), "Launcher data");
                out.push(place(Kind::Instances, "Instances", r.join("profiles"), true));
                if let Some(c) = read_small(&r.join("settings.json")).and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).and_then(|j| j.get("custom_dir").and_then(|d| d.as_str().map(String::from))).filter(|d| !d.is_empty()) {
                    out.push(place(Kind::Instances, "Instances (chosen folder)", configured(r, &c).join("profiles"), true));
                }
            }
        }
        "prism" | "multimc" => {
            let (name, cfg, flat) = if family == "prism" { ("PrismLauncher", "prismlauncher.cfg", "org.prismlauncher.PrismLauncher") } else { ("MultiMC", "multimc.cfg", "") };
            let mut roots = vec![e.roaming.join(name), e.share().join(name)];
            if !flat.is_empty() { roots.push(e.flatpak(flat).join("data").join(name)) }
            for r in roots.iter().filter(|r| r.is_dir()) {
                data(r.clone(), "Launcher data");
                let inst = read_small(&r.join(cfg)).and_then(|t| ini_value(&t, "InstanceDir")).map(|d| configured(r, &d)).unwrap_or_else(|| r.join("instances"));
                out.push(place(Kind::Instances, "Instances", inst, true));
            }
        }
        "curseforge" => {
            for r in [e.home.join("curseforge"), e.home.join("Documents/curseforge"), e.roaming.join("CurseForge"), e.share().join("curseforge")].iter().filter(|r| r.is_dir()) {
                data(r.clone(), "Launcher data");
                out.push(place(Kind::Instances, "Instances", r.join("minecraft/Instances"), true));
            }
        }
        "atlauncher" => {
            for r in [e.roaming.join("ATLauncher"), e.share().join("ATLauncher"), e.flatpak("com.atlauncher.ATLauncher").join("data/ATLauncher")].iter().filter(|r| r.is_dir()) {
                data(r.clone(), "Launcher data");
                out.push(place(Kind::Instances, "Instances", r.join("instances"), true));
            }
        }
        "lunar" => { for r in [e.home.join(".lunarclient"), e.flatpak("com.lunarclient.LunarClient").join(".lunarclient")] { data(r, "Launcher data") } }
        "badlion" => { for r in [e.roaming.join("BadlionClient"), e.home.join(".badlion"), e.home.join(".badlionclient")] { data(r, "Launcher data") } }
        "heroic" => {
            for r in [e.roaming.join("heroic"), e.home.join(".config/heroic"), e.flatpak("com.heroicgameslauncher.hgl").join("config/heroic")] { data(r, "Launcher data") }
            for r in [e.home.join("Games/Heroic")] { v.push(place(Kind::Data, "Wine prefixes and games", r, false)) }
        }
        "roblox" => { data(e.local.join("Roblox"), "Game files and cache"); }
        "osu" => {
            for r in [e.local.join("osu!"), e.share().join("osu"), e.flatpak("sh.ppy.osu").join("data/osu")].iter().filter(|r| r.is_dir()) {
                data(r.clone(), "Game files");
                out.push(place(Kind::Data, "Beatmaps", r.join("Songs"), false));
            }
        }
        "vortex" => { data(e.roaming.join("Vortex"), "Mod manager data and downloads") }
        "mo2" => { data(e.local.join("ModOrganizer"), "Mod manager data") }
        _ => {}
    }
    v.extend(out);
    v.retain(|p| p.path.is_dir());
    v
}

/// The per-game folders Steam keeps next to a library's `common` folder: workshop content, shader cache and (Linux) Proton data.
pub fn steam_extras(steamapps: &Path, appid: &str) -> Vec<Place> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return vec![] }
    let mut v = vec![
        place(Kind::Workshop, "Workshop content", steamapps.join("workshop/content").join(appid), false),
        place(Kind::Cache, "Shader cache", steamapps.join("shadercache").join(appid), false),
        place(Kind::Data, "Proton data and saves", steamapps.join("compatdata").join(appid), false),
    ];
    v.retain(|p| p.path.is_dir());
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(p: &Path) { std::fs::create_dir_all(p).unwrap() }

    #[test]
    fn families_by_name_and_source() {
        assert_eq!(family("Modrinth App", "app"), Some("modrinth"));
        assert_eq!(family("Minecraft Launcher", "mcj"), Some("minecraft"));
        assert_eq!(family("Minecraft Bedrock", "mcb"), Some("bedrock"));
        assert_eq!(family("Minecraft Dungeons", "steam"), None);
        assert_eq!(family("Prism Launcher", "app"), Some("prism"));
        assert_eq!(family("osu!", "native"), Some("osu"));
        assert_eq!(family("Half-Life 2", "steam"), None);
    }

    #[test]
    fn official_minecraft_on_windows_and_linux() {
        let t = tempfile::tempdir().unwrap();
        let w = Env::under(t.path(), true);
        mk(&w.roaming.join(".minecraft/saves/My World")); mk(&w.roaming.join(".minecraft/mods"));
        let p = places("minecraft", &w);
        assert!(p.iter().any(|x| x.kind == Kind::Data) && p.iter().any(|x| x.kind == Kind::Worlds && x.children) && p.iter().any(|x| x.kind == Kind::Mods));
        assert_eq!(children(p.iter().find(|x| x.kind == Kind::Worlds).unwrap())[0].0, "My World");
        // Flatpak
        let t2 = tempfile::tempdir().unwrap();
        let l = Env::under(t2.path(), false);
        mk(&l.home.join(".var/app/com.mojang.Minecraft/.minecraft/saves"));
        assert!(places("minecraft", &l).iter().any(|x| x.kind == Kind::Worlds));
    }

    #[test]
    fn bedrock_uwp_package_and_user_worlds() {
        let t = tempfile::tempdir().unwrap();
        let e = Env::under(t.path(), true);
        mk(&e.local.join("Packages/Microsoft.MinecraftUWP_8wekyb3d8bbwe/LocalState/games/com.mojang/minecraftWorlds/w1"));
        mk(&e.roaming.join("Minecraft Bedrock/Users/Shared/games/com.mojang/minecraftWorlds/w2"));
        let p = places("bedrock", &e);
        assert_eq!(p.iter().filter(|x| x.kind == Kind::Worlds).count(), 2);
        assert_eq!(p.iter().filter(|x| x.kind == Kind::Data).count(), 2);
    }

    #[test]
    fn prism_moved_instance_folder_is_read_from_plain_config() {
        let t = tempfile::tempdir().unwrap();
        let e = Env::under(t.path(), true);
        let moved = t.path().join("elsewhere/inst");
        mk(&moved.join("Pack One")); mk(&e.roaming.join("PrismLauncher/instances"));
        std::fs::write(moved.join("Pack One/instance.cfg"), "name=Cool Pack\n").unwrap();
        std::fs::write(e.roaming.join("PrismLauncher/prismlauncher.cfg"), format!("[General]\nInstanceDir={}\nAccount=secret\n", moved.display())).unwrap();
        let p = places("prism", &e);
        let inst = p.iter().find(|x| x.kind == Kind::Instances).unwrap();
        assert_eq!(inst.path, moved);
        assert_eq!(children(inst)[0].0, "Cool Pack");
    }

    #[test]
    fn modrinth_profiles_and_steam_extras() {
        let t = tempfile::tempdir().unwrap();
        let e = Env::under(t.path(), false);
        mk(&e.share().join("ModrinthApp/profiles/Fabulously"));
        let p = places("modrinth", &e);
        assert!(p.iter().any(|x| x.kind == Kind::Instances && x.path.ends_with("profiles")));
        let sa = t.path().join("steamapps");
        mk(&sa.join("workshop/content/220")); mk(&sa.join("shadercache/220")); mk(&sa.join("compatdata/220"));
        let x = steam_extras(&sa, "220");
        assert_eq!(x.len(), 3);
        assert!(steam_extras(&sa, "../x").is_empty());
    }
}
