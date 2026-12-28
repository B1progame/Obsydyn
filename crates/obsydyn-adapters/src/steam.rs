use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::PathBuf;

pub struct SteamAdapter {
    /// `steamapps` folders of each Steam library.
    libraries: Vec<PathBuf>,
    /// Steam's own record of an app's name, for manifests that only say `appid_<n>`.
    known_name: fn(&str) -> Option<String>,
}

impl SteamAdapter {
    pub fn new(libraries: Vec<PathBuf>) -> Self {
        SteamAdapter { libraries, known_name: steam_known_name }
    }
}

#[cfg(windows)]
fn steam_known_name(appid: &str) -> Option<String> {
    let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).open_subkey(format!(r"Software\Valve\Steam\Apps\{appid}")).ok()?;
    key.get_value::<String, _>("Name").ok()
}

/// Outside Windows Steam keeps the same record in `registry.vdf`.
#[cfg(not(windows))]
fn steam_known_name(appid: &str) -> Option<String> {
    let home = PathBuf::from(std::env::var_os("HOME")?);
    [".steam/registry.vdf", ".var/app/com.valvesoftware.Steam/.steam/registry.vdf"].iter()
        .find_map(|p| fs::read_to_string(home.join(p)).ok().and_then(|t| name_in_registry(&t, appid)))
}

/// The `name` of one app inside the text of `registry.vdf`: `"<appid>" { ... "name" "..." }`.
#[cfg(any(test, not(windows)))]
fn name_in_registry(text: &str, appid: &str) -> Option<String> {
    let mut lines = text.lines().map(str::trim);
    while let Some(line) = lines.next() {
        if line != format!("\"{appid}\"") || lines.next() != Some("{") { continue }
        let mut depth = 0;
        for inner in lines.by_ref() {
            match inner {
                "{" => depth += 1,
                "}" if depth == 0 => break,
                "}" => depth -= 1,
                _ if depth == 0 => {
                    let p: Vec<&str> = inner.split('"').collect();
                    if p.len() >= 4 && p[1].eq_ignore_ascii_case("name") { return Some(p[3].to_string()) }
                }
                _ => {}
            }
        }
    }
    None
}

/// Reads `"key"  "value"` lines from a Valve .acf file.
fn acf_value(text: &str, key: &str) -> Option<String> {
    for line in text.lines() {
        let parts: Vec<&str> = line.split('"').collect();
        if parts.len() >= 4 && parts[1].eq_ignore_ascii_case(key) {
            return Some(parts[3].to_string());
        }
    }
    None
}

/// Steam also installs tools and programs; they are not games for the Home row.
fn is_tool(name: &str) -> bool {
    const EXACT: [&str; 6] = ["SteamVR", "OBS Studio", "Wallpaper Engine", "Lossless Scaling", "Blender", "Steam Audio"];
    const PARTS: [&str; 6] = ["Mod Loader", "Dedicated Server", "Soundtrack", " SDK", "Modeler", "Redistributable"];
    name.starts_with("Proton")
        || name.starts_with("Steam Linux Runtime")
        || name.starts_with("Steamworks Common Redistributables")
        || EXACT.iter().any(|t| t.eq_ignore_ascii_case(name))
        || PARTS.iter().any(|p| name.contains(p))
}

impl Adapter for SteamAdapter {
    fn source(&self) -> Source {
        Source::Steam
    }

    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for lib in &self.libraries {
            let Ok(dir) = fs::read_dir(lib) else { continue };
            for e in dir.filter_map(|e| e.ok()) {
                let name = e.file_name().to_string_lossy().to_string();
                if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                    continue;
                }
                let Ok(text) = fs::read_to_string(e.path()) else { continue };
                let (Some(appid), Some(title)) = (acf_value(&text, "appid"), acf_value(&text, "name")) else { continue };
                // Steam writes "appid_<n>" while it does not know the name yet (or something overwrote it): ask
                // Steam's own record, and only then take the folder name
                let placeholder = format!("appid_{appid}");
                let title = if title == placeholder {
                    (self.known_name)(&appid).map(|n| n.trim().to_string()).filter(|n| !n.is_empty() && !n.starts_with("appid_"))
                        .or_else(|| acf_value(&text, "installdir").map(|d| d.replace('_', " ")))
                        .unwrap_or(title)
                } else { title };
                if is_tool(&title) {
                    continue;
                }
                let mut g = Game::new(Source::Steam, &appid, &title);
                g.native_id = Some(appid);
                // its folder: Steam starts it, Obsydyn watches the game's own process in there
                if let Some(dir) = acf_value(&text, "installdir") { g.exe = Some(lib.join("common").join(dir)) }
                out.push(g);
            }
        }
        out.sort_by(|a, b| a.title.cmp(&b.title));
        out
    }
}

/// Steam's own play time (minutes) and last played time (Unix seconds) per app id, from a user's
/// `userdata/<id>/config/localconfig.vdf`.
pub fn steam_playtimes(localconfig: &str) -> Vec<(String, u64, u64)> {
    // a small reader for Valve's key-value text: "key" "value" pairs and "key" { ... } blocks
    let mut path: Vec<String> = Vec::new();
    let mut pending: Option<String> = None;
    let mut out: Vec<(String, u64, u64)> = Vec::new();
    let mut cur: Option<(String, u64, u64)> = None;
    let mut chars = localconfig.chars().peekable();
    let in_apps = |p: &[String]| p.len() >= 5 && p[p.len() - 5..p.len() - 1].iter().map(|s| s.to_lowercase()).eq(["software", "valve", "steam", "apps"].iter().map(|s| s.to_string()));
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                let mut tok = String::new();
                while let Some(c) = chars.next() {
                    if c == '\\' { if let Some(n) = chars.next() { tok.push(n) } continue }
                    if c == '"' { break }
                    tok.push(c);
                }
                match pending.take() {
                    None => pending = Some(tok),
                    Some(key) => {
                        if let Some(entry) = cur.as_mut() {
                            if key.eq_ignore_ascii_case("Playtime") { entry.1 = tok.parse().unwrap_or(0) }
                            if key.eq_ignore_ascii_case("LastPlayed") { entry.2 = tok.parse().unwrap_or(0) }
                        }
                    }
                }
            }
            '{' => {
                path.push(pending.take().unwrap_or_default());
                if in_apps(&path) { cur = Some((path.last().cloned().unwrap_or_default(), 0, 0)) }
            }
            '}' => {
                if in_apps(&path) {
                    if let Some(e) = cur.take() { if e.1 > 0 || e.2 > 0 { out.push(e) } }
                }
                path.pop();
            }
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_play_time_and_last_played_come_from_localconfig() {
        let text = "\"UserLocalConfigStore\"
{
	\"Software\"
	{
		\"Valve\"
		{
			\"Steam\"
			{
				\"apps\"
				{
					\"7\"
					{
						\"cloud\"
						{
							\"last_sync_state\"	\"synchronized\"
						}
					}
					\"11020\"
					{
						\"LastPlayed\"	\"1784397856\"
						\"Playtime\"	\"263\"
					}
				}
			}
		}
	}
	\"apps\"
	{
		\"5\"
		{
			\"Playtime\"	\"9\"
		}
	}
}
";
        assert_eq!(steam_playtimes(text), vec![("11020".to_string(), 263, 1784397856)]);
    }
    use tempfile::tempdir;

    #[test]
    fn a_placeholder_name_falls_back_to_the_folder() {
        let t = tempfile::tempdir().unwrap();
        for (id, dir) in [("367450", "Poly Bridge"), ("431960", "wallpaper_engine")] {
            fs::write(t.path().join(format!("appmanifest_{id}.acf")), format!("\"AppState\"\n{{\n\t\"appid\"\t\"{id}\"\n\t\"name\"\t\"appid_{id}\"\n\t\"installdir\"\t\"{dir}\"\n}}\n")).unwrap();
        }
        let games = SteamAdapter { libraries: vec![t.path().to_path_buf()], known_name: |_| None }.scan();
        assert_eq!(games.iter().map(|g| g.title.as_str()).collect::<Vec<_>>(), ["Poly Bridge"]);
    }

    #[test]
    fn steams_own_record_names_a_placeholder() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("appmanifest_255710.acf"), "\"AppState\"\n{\n\t\"appid\"\t\"255710\"\n\t\"name\"\t\"appid_255710\"\n\t\"installdir\"\t\"Cities_Skylines\"\n}\n").unwrap();
        let adapter = SteamAdapter { libraries: vec![t.path().to_path_buf()], known_name: |id| (id == "255710").then(|| "Cities: Skylines".to_string()) };
        assert_eq!(adapter.scan()[0].title, "Cities: Skylines");
        let registry = "\"Registry\"\n{\n \"apps\"\n {\n  \"255710\"\n  {\n   \"Installed\" \"1\"\n   \"name\" \"Cities: Skylines\"\n  }\n  \"620\"\n  {\n   \"name\" \"Portal 2\"\n  }\n }\n}\n";
        assert_eq!(name_in_registry(registry, "255710").as_deref(), Some("Cities: Skylines"));
        assert_eq!(name_in_registry(registry, "620").as_deref(), Some("Portal 2"));
        assert_eq!(name_in_registry(registry, "1"), None);
    }

    #[test]
    fn steam_reads_appmanifest_acf_name_and_appid() {
        let t = tempdir().unwrap();
        fs::write(
            t.path().join("appmanifest_620.acf"),
            "\"AppState\"\n{\n\t\"appid\"\t\t\"620\"\n\t\"name\"\t\t\"Portal 2\"\n\t\"installdir\"\t\"Portal 2\"\n}\n",
        )
        .unwrap();
        fs::write(t.path().join("appmanifest_1493710.acf"), "\"AppState\"\n{\n\t\"appid\"\t\"1493710\"\n\t\"name\"\t\"Proton Experimental\"\n}\n").unwrap();
        fs::write(t.path().join("appmanifest_bad.acf"), "not a manifest").unwrap();
        let games = SteamAdapter::new(vec![t.path().into()]).scan();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Portal 2");
        assert_eq!(games[0].native_id.as_deref(), Some("620"));
    }

    #[test]
    fn missing_library_is_skipped() {
        assert!(SteamAdapter::new(vec!["/nope".into()]).scan().is_empty());
    }
}
