//! Source add-ons: a launcher described in a small JSON file in the app's `sources/` folder, no code.
//! See `docs/source-addons.md`.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Deserialize, Clone, Debug)]
pub struct Rule {
    /// Where to look: path segments with `*` and `?`, and `{home}`-style variables.
    pub glob: String,
    /// Title template; default: the folder name (a matched folder) or the file's folder.
    #[serde(default)]
    pub title: Option<String>,
    /// Program template. Without it, `link` is opened.
    #[serde(default)]
    pub exe: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub link: Option<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Addon {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub icon: Option<String>,
    /// "windows", "linux"; empty means both
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub install: Option<String>,
    pub scan: Vec<Rule>,
}

impl Addon {
    pub fn on_this_os(&self) -> bool {
        let me = if cfg!(windows) { "windows" } else { "linux" };
        self.platforms.is_empty() || self.platforms.iter().any(|p| p.eq_ignore_ascii_case(me))
    }
}

/// Every valid add-on in a folder (bad files are skipped, with the reason).
pub fn load_addons(dir: &Path) -> (Vec<Addon>, Vec<String>) {
    let (mut ok, mut bad) = (Vec::new(), Vec::new());
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("json"))).collect();
    files.sort();
    for f in files {
        let name = f.file_name().unwrap_or_default().to_string_lossy().to_string();
        match std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|t| serde_json::from_str::<Addon>(t.trim_start_matches('\u{feff}')).map_err(|e| e.to_string())) {
            Ok(a) if a.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') && !a.id.is_empty() && !ok.iter().any(|o: &Addon| o.id == a.id) => ok.push(a),
            Ok(a) => bad.push(format!("{name}: id \"{}\" is empty, has odd characters or is used twice", a.id)),
            Err(e) => bad.push(format!("{name}: {e}")),
        }
    }
    (ok, bad)
}

pub struct AddonAdapter { addon: Addon, vars: HashMap<String, String> }
impl AddonAdapter {
    pub fn new(addon: Addon, vars: HashMap<String, String>) -> Self { AddonAdapter { addon, vars } }
}

fn matches(pat: &str, s: &str) -> bool {
    let (p, s): (Vec<char>, Vec<char>) = (pat.to_lowercase().chars().collect(), s.to_lowercase().chars().collect());
    fn go(p: &[char], s: &[char]) -> bool {
        match p.first() {
            None => s.is_empty(),
            Some('*') => (0..=s.len()).any(|i| go(&p[1..], &s[i..])),
            Some('?') => !s.is_empty() && go(&p[1..], &s[1..]),
            Some(c) => s.first() == Some(c) && go(&p[1..], &s[1..]),
        }
    }
    go(&p, &s)
}

/// Paths a pattern matches (patterns have no `**`; at most 2000 results).
pub fn expand_glob(pattern: &str) -> Vec<PathBuf> {
    let pat = pattern.replace('\\', "/");
    let mut parts = pat.split('/').filter(|s| !s.is_empty());
    let first = if pat.starts_with('/') { "/".to_string() } else { parts.next().unwrap_or("").to_string() };
    let first = if first.ends_with(':') { format!("{first}/") } else { first };
    let mut cur = vec![PathBuf::from(first)];
    for seg in parts {
        let mut next = Vec::new();
        for base in &cur {
            if seg.contains('*') || seg.contains('?') {
                for e in std::fs::read_dir(base).into_iter().flatten().flatten() {
                    if matches(seg, &e.file_name().to_string_lossy()) { next.push(e.path()) }
                }
            } else {
                let p = base.join(seg);
                if p.exists() { next.push(p) }
            }
        }
        next.sort();
        next.truncate(2000);
        cur = next;
    }
    cur
}

fn lookup<'a>(v: &'a Value, path: &str) -> &'a Value {
    path.split('.').fold(v, |v, k| match k.parse::<usize>() { Ok(i) if v.is_array() => &v[i], _ => &v[k] })
}

/// Fills `{dir}`, `{file}`, `{stem}`, `{folder}`, `{json:a.b}`, `{line:Key=}` and the variables.
fn fill(t: &str, vars: &HashMap<String, String>, hit: &Path, json: &Value, lines: &str) -> String {
    let mut out = String::new();
    let mut rest = t;
    while let Some(s) = rest.find('{') {
        out.push_str(&rest[..s]);
        let Some(e) = rest[s..].find('}') else { break };
        let k = &rest[s + 1..s + e];
        let dir = if hit.is_dir() { hit.to_path_buf() } else { hit.parent().map(|p| p.to_path_buf()).unwrap_or_default() };
        let v = if let Some(j) = k.strip_prefix("json:") {
            match lookup(json, j) { Value::String(s) => s.clone(), Value::Null => String::new(), v => v.to_string() }
        } else if let Some(p) = k.strip_prefix("line:") {
            lines.lines().find_map(|l| l.trim().strip_prefix(p)).unwrap_or("").trim().trim_matches('"').to_string()
        } else {
            match k {
                "dir" => dir.to_string_lossy().to_string(),
                "file" => hit.to_string_lossy().to_string(),
                "stem" => hit.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                "folder" => dir.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default(),
                v => vars.get(v).cloned().unwrap_or_default(),
            }
        };
        out.push_str(&v);
        rest = &rest[s + e + 1..];
    }
    out.push_str(rest);
    out
}

fn short_hash(s: &str) -> String {
    let mut h: u32 = 2166136261;
    for b in s.bytes() { h = (h ^ b as u32).wrapping_mul(16777619) }
    format!("{h:08x}")
}

impl Adapter for AddonAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        if !self.addon.on_this_os() { return vec![] }
        let mut out: Vec<Game> = Vec::new();
        for r in &self.addon.scan {
            let none = Value::Null;
            for hit in expand_glob(&fill(&r.glob, &self.vars, Path::new(""), &none, "")) {
                let body = if hit.is_file() { std::fs::read_to_string(&hit).unwrap_or_default() } else { String::new() };
                let j: Value = serde_json::from_str(body.trim_start_matches('\u{feff}')).unwrap_or(Value::Null);
                let f = |t: &str| fill(t, &self.vars, &hit, &j, &body);
                let title = f(r.title.as_deref().unwrap_or("{folder}")).trim().to_string();
                if title.is_empty() { continue }
                let id = format!("addon-{}-{}", self.addon.id, short_hash(&hit.to_string_lossy()));
                let mut g = Game::new(Source::Native, &id, &title);
                if let Some(e) = &r.exe {
                    let exe = PathBuf::from(f(e));
                    if !exe.is_file() { continue }
                    g.args = r.args.iter().map(|a| f(a)).collect();
                    g.exe = Some(exe);
                } else if let Some(l) = &r.link {
                    let l = f(l);
                    if !(l.contains("://") || l.contains(':')) || l.starts_with("file:") || l.starts_with("javascript:") { continue }
                    g.native_id = Some(format!("link:{l}"));
                    g.exe = hit.is_dir().then(|| hit.clone());
                } else { continue }
                if !out.iter().any(|o| o.id == g.id) { out.push(g) }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_addon_finds_games_by_exe_and_by_link() {
        let t = tempfile::tempdir().unwrap();
        let games = t.path().join("games");
        for (d, name) in [("a", "Alpha"), ("b", "Beta")] {
            std::fs::create_dir_all(games.join(d)).unwrap();
            std::fs::write(games.join(d).join("game.json"), format!(r#"{{"name":"{name}","exe":"{d}.bin","meta":{{"id":"{d}1"}}}}"#)).unwrap();
        }
        std::fs::write(games.join("a/a.bin"), "").unwrap();
        let mk = |t: &str| serde_json::from_str::<Addon>(t).unwrap();
        let vars: HashMap<String, String> = [("root".to_string(), games.to_string_lossy().replace('\\', "/"))].into();
        let by_exe = mk(r#"{"id":"x","name":"X","scan":[{"glob":"{root}/*/game.json","title":"{json:name}","exe":"{dir}/{json:exe}","args":["--id","{json:meta.id}"]}]}"#);
        let g = AddonAdapter::new(by_exe, vars.clone()).scan();
        // Beta has no program file, so it is left out
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].title.as_str(), g[0].args.clone()), ("Alpha", vec!["--id".to_string(), "a1".to_string()]));
        let by_link = mk(r#"{"id":"y","name":"Y","scan":[{"glob":"{root}/*/game.json","title":"{json:name}","link":"mylauncher://play/{json:meta.id}"}]}"#);
        let g = AddonAdapter::new(by_link, vars).scan();
        assert_eq!(g.len(), 2);
        assert_eq!(g[1].native_id.as_deref(), Some("link:mylauncher://play/b1"));
    }

    #[test]
    fn bad_addon_files_are_reported() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("ok.json"), r#"{"id":"ok","name":"Ok","scan":[]}"#).unwrap();
        std::fs::write(t.path().join("bad.json"), "{").unwrap();
        std::fs::write(t.path().join("odd.json"), r#"{"id":"a b","name":"x","scan":[]}"#).unwrap();
        let (ok, bad) = load_addons(t.path());
        assert_eq!((ok.len(), bad.len()), (1, 2));
    }

    #[test]
    fn glob_matches_case_insensitively() {
        assert!(matches("*.LPL", "sega.lpl"));
        assert!(!matches("a?c", "ac"));
    }
}
