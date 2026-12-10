//! Opt-in, anonymous report: which launcher sources this PC has and how many of their games can
//! start. Sent at most once a week, only when the person turned it on, and only by builds made
//! with OBSYDYN_TELEMETRY_URL (see telemetry/worker). No names, titles, paths or IDs.

use serde::Serialize;

/// Where reports go; none in builds made without the address.
pub const URL: Option<&str> = option_env!("OBSYDYN_TELEMETRY_URL");

#[derive(Serialize)]
pub struct SourceReport {
    pub id: String,
    pub present: bool,
    pub games: usize,
    pub failing: usize,
}

#[derive(Serialize)]
pub struct Report {
    pub version: String,
    pub os: String,
    pub distro: String,
    pub games: usize,
    pub added: usize,
    pub sources: Vec<SourceReport>,
}

fn distro() -> String {
    let text = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    text.lines().find_map(|l| l.strip_prefix("ID=")).map(|v| v.trim_matches('"').chars().filter(|c| c.is_ascii_alphanumeric() || "._-".contains(*c)).take(24).collect()).unwrap_or_default()
}

pub fn build(extra: &str, added: usize) -> Report {
    let mut sources = Vec::new();
    let mut games = 0;
    for s in crate::sources::all(extra) {
        let found = crate::sources::scan(&s);
        let failing = found.iter().filter(|g| crate::sources::startable(g).is_err()).count();
        games += found.len();
        sources.push(SourceReport { id: s.id.to_string(), present: s.present, games: found.len(), failing });
    }
    Report {
        version: env!("CARGO_PKG_VERSION").into(),
        os: if cfg!(windows) { "windows" } else if cfg!(target_os = "linux") { "linux" } else if cfg!(target_os = "macos") { "macos" } else { "other" }.into(),
        distro: distro(),
        games: games + added,
        added,
        sources,
    }
}

pub fn send(r: &Report) -> Result<(), String> {
    let url = URL.ok_or("Reports are not set up in this build")?;
    ureq::post(url).timeout(std::time::Duration::from_secs(10)).send_json(serde_json::to_value(r).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_report_names_no_game_and_no_path() {
        let r = build("", 2);
        let text = serde_json::to_string(&r).unwrap();
        assert!(r.added == 2 && !r.sources.is_empty());
        assert!(!text.contains(std::path::MAIN_SEPARATOR) && !text.contains("/Users") && !text.contains("title"), "{text}");
    }
}
