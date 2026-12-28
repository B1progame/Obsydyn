//! "Make space": opens the uninstall of the launcher a game belongs to. Obsydyn itself deletes nothing;
//! the launcher asks its own question and removes its own files.

use obsydyn_core::Source;

/// Where the person removes a game of this source, and the address that opens it.
pub fn place(source: Source, native_id: &str, windows: bool) -> (&'static str, String) {
    let num = !native_id.is_empty() && native_id.len() < 20 && native_id.chars().all(|c| c.is_ascii_digit());
    // installed by Heroic: Heroic removes it, whichever store it is from
    if native_id.starts_with("heroic:") { return ("heroic", "heroic://ping".into()) }
    match source {
        Source::Steam if num => ("steam", format!("steam://uninstall/{native_id}")),
        Source::Epic if windows => ("epic", "com.epicgames.launcher://store/library".into()),
        Source::Gog if windows && num => ("gog", format!("goggalaxy://openGameView/{native_id}")),
        Source::Epic | Source::Gog if !windows => ("heroic", "heroic://".into()),
        Source::Ubisoft if windows => ("ubisoft", "uplay://".into()),
        _ if windows => ("windows", "ms-settings:appsfeatures".into()),
        _ => ("none", String::new()),
    }
}

/// Opens it and says which place was opened.
#[tauri::command]
pub async fn cleanup_uninstall(app: tauri::State<'_, std::sync::Mutex<crate::App>>, id: String) -> Result<&'static str, String> {
    let (source, native) = {
        let a = app.lock().map_err(|e| e.to_string())?;
        let g = a.store.list_games().map_err(|e| e.to_string())?.into_iter().find(|g| g.id.0 == id && g.installed).ok_or("That game is not installed")?;
        (g.source, g.native_id.unwrap_or_default())
    };
    let (at, url) = place(source, &native, cfg!(windows));
    if url.is_empty() { return Err("Remove this one in the program that installed it".into()) }
    open(url).map(|_| at)
}

/// Hands a launcher's own link to the system.
pub fn open(url: String) -> Result<(), String> {
    #[cfg(windows)]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_launcher_removes_its_own_games() {
        assert_eq!(place(Source::Steam, "620", true), ("steam", "steam://uninstall/620".into()));
        assert_eq!(place(Source::Epic, "Fortnite", true).0, "epic");
        assert_eq!(place(Source::Epic, "Fortnite", false).0, "heroic");
        assert_eq!(place(Source::Gog, "heroic:gog:9", true), ("heroic", "heroic://ping".into()));
        assert_eq!(place(Source::Native, "", true), ("windows", "ms-settings:appsfeatures".into()));
        assert_eq!(place(Source::Native, "", false), ("none", String::new()));
        // an id that is not a Steam number never reaches the address
        assert_eq!(place(Source::Steam, "620/../x", true).0, "windows");
    }
}
