//! New wallpapers without a new version of the app. They lie in the project's public folder on GitHub:
//! `scenes/pictures` holds plain pictures (the file name is their name), `scenes/live` holds live landscapes
//! (`<id>.js`, first line `// {"kit":1,"names":{"en":"..."}}`, and `<id>.jpg` as its preview). What is new or
//! changed is downloaded, what was taken away there goes here too. Without a connection everything already
//! here keeps working. A landscape's code is only handed to a closed-off frame (lib/land/frame.ts), never run here.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const REPO: &str = "B1progame/Obsydyn";
/// What the landscapes may expect from the engine in this app. Ones made for a newer engine wait for an update.
const KIT: u32 = 1;
const MOST: usize = 400;
const PICTURE_MAX: u64 = 30_000_000;
const CODE_MAX: u64 = 600_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind { Pictures, Live }

impl Kind {
    fn folder(self) -> &'static str { match self { Kind::Pictures => "pictures", Kind::Live => "live" } }
}

/// One file as GitHub lists it.
#[derive(Debug, Clone, Deserialize)]
struct Remote { name: String, size: u64, sha: String, #[serde(rename = "type")] what: String }

/// One file as it lies here, under its checksum, so that no name from outside becomes a path.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Have { kind: Kind, name: String, sha: String }

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Wall { id: String, live: bool, name: String, names: HashMap<String, String> }

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Looked { new: usize, all: usize, newer_app: usize, left: usize }

#[derive(Debug, Default, Deserialize)]
struct Head { #[serde(default)] kit: u32, #[serde(default)] names: HashMap<String, String> }

fn split(name: &str) -> Option<(&str, String)> { name.rsplit_once('.').map(|(a, b)| (a, b.to_ascii_lowercase())) }

fn wanted(kind: Kind, r: &Remote) -> bool {
    let Some((stem, ext)) = split(&r.name) else { return false };
    let plain = !stem.is_empty() && r.name.len() <= 120 && !r.name.starts_with('.') && !r.name.chars().any(|c| c.is_control() || "/\\:*?\"<>|".contains(c));
    let sha = r.sha.len() == 40 && r.sha.bytes().all(|b| b.is_ascii_hexdigit());
    let picture = matches!(ext.as_str(), "jpg" | "jpeg" | "png" | "webp");
    r.what == "file" && plain && sha && match kind {
        Kind::Pictures => picture && r.size <= PICTURE_MAX,
        Kind::Live => stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') && ((ext == "js" && r.size <= CODE_MAX) || (ext == "jpg" && r.size <= 2_000_000)),
    }
}

/// The checksum git gives a file.
fn git_sha(bytes: &[u8]) -> String {
    let mut h = Sha1::new();
    h.update(format!("blob {}\0", bytes.len()).as_bytes());
    h.update(bytes);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn index(dir: &Path) -> Vec<Have> { std::fs::read(dir.join("index.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default() }
fn write_whole(p: &Path, bytes: &[u8]) -> Result<(), String> {
    let part = p.with_extension("part");
    std::fs::write(&part, bytes).and_then(|_| std::fs::rename(&part, p)).map_err(|e| e.to_string())
}

/// Brings `dir` to what the folders on GitHub hold. `list` and `get` are the connection.
/// Returns how many are new and how many files could not be fetched this time.
fn sync(dir: &Path, list: impl Fn(Kind) -> Result<Vec<Remote>, String>, get: impl Fn(Kind, &str, u64) -> Result<Vec<u8>, String>, stop: impl Fn() -> bool) -> Result<(usize, usize), String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let before = index(dir);
    // both lists first: when one cannot be read, nothing is taken away
    let mut all = Vec::new();
    for kind in [Kind::Pictures, Kind::Live] { all.extend(list(kind)?.into_iter().filter(|r| wanted(kind, r)).take(MOST).map(|r| (kind, r))) }
    let (mut now, mut new, mut left) = (Vec::new(), 0, 0);
    for (kind, r) in all {
        let file = dir.join(&r.sha);
        let old = before.iter().find(|h| h.kind == kind && h.name == r.name);
        if !file.is_file() {
            let got = if stop() { Err("stopped".to_string()) } else { get(kind, &r.name, r.size) };
            match got {
                Ok(b) if git_sha(&b) == r.sha => {
                    write_whole(&file, &b)?;
                    if kind == Kind::Pictures || r.name.to_ascii_lowercase().ends_with(".js") { new += 1 }
                }
                // not complete, or changed just now: the one from before stays until the next look
                _ => { left += 1; if let Some(o) = old { now.push(o.clone()) } continue }
            }
        }
        now.push(Have { kind, name: r.name, sha: r.sha });
    }
    write_whole(&dir.join("index.json"), &serde_json::to_vec(&now).map_err(|e| e.to_string())?)?;
    for h in before.iter().filter(|h| !now.iter().any(|n| n.sha == h.sha)) {
        let _ = std::fs::remove_file(dir.join(&h.sha));
        let _ = std::fs::remove_file(dir.join(format!("{}.small", h.sha)));
    }
    Ok((new, left))
}

fn head(code: &str) -> Head {
    code.lines().next().and_then(|l| l.strip_prefix("//")).and_then(|l| serde_json::from_str(l.trim()).ok()).unwrap_or(Head { kit: u32::MAX, ..Head::default() })
}

fn walls(dir: &Path) -> (Vec<Wall>, usize) {
    let (mut out, mut newer) = (Vec::new(), 0);
    for h in index(dir) {
        let Some((stem, ext)) = split(&h.name) else { continue };
        if h.kind == Kind::Pictures { out.push(Wall { id: format!("pictures/{stem}"), live: false, name: stem.replace(['_', '-'], " ").trim().to_string(), names: HashMap::new() }); continue }
        if ext != "js" { continue }
        let Ok(code) = std::fs::read_to_string(dir.join(&h.sha)) else { continue };
        let hd = head(&code);
        if hd.kit > KIT { newer += 1; continue }
        out.push(Wall { id: format!("live/{stem}"), live: true, name: hd.names.get("en").cloned().unwrap_or_else(|| stem.to_string()), names: hd.names });
    }
    out.sort_by(|a, b| b.live.cmp(&a.live).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    (out, newer)
}

fn find(dir: &Path, id: &str, exts: &[&str]) -> Option<PathBuf> {
    let (folder, stem) = id.split_once('/')?;
    let h = index(dir).into_iter().find(|h| h.kind.folder() == folder && split(&h.name).is_some_and(|(s, e)| s == stem && exts.contains(&e.as_str())))?;
    Some(dir.join(h.sha)).filter(|p| p.is_file())
}

/// The picture for the screen, or a small one for the list; made once and kept.
fn image(dir: &Path, id: &str, small: bool) -> Result<String, String> {
    let gone = || "That picture cannot be opened".to_string();
    let p = find(dir, id, &["jpg", "jpeg", "png", "webp"]).ok_or_else(gone)?;
    let kept = PathBuf::from(format!("{}.small", p.display()));
    if small { if let Ok(b) = std::fs::read(&kept) { return Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(b))) } }
    let img = image::load_from_memory(&std::fs::read(&p).map_err(|_| gone())?).map_err(|_| gone())?;
    let (w, h) = if small { (480, 480) } else { (3840, 2560) };
    let img = if img.width() > w || img.height() > h { img.thumbnail(w, h) } else { img };
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, if small { 82 } else { 90 }).encode_image(&img.to_rgb8()).map_err(|e| e.to_string())?;
    if small { let _ = write_whole(&kept, &out); }
    Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(out)))
}

fn escape(name: &str) -> String { name.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }

fn agent() -> ureq::Agent { ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(12)).timeout(Duration::from_secs(60)).user_agent("Obsydyn").build() }

fn list(kind: Kind) -> Result<Vec<Remote>, String> {
    match agent().get(&format!("https://api.github.com/repos/{REPO}/contents/scenes/{}?ref=master", kind.folder())).set("Accept", "application/vnd.github+json").call() {
        Ok(r) => r.into_json().map_err(|e| e.to_string()),
        // the folder does not exist (yet)
        Err(ureq::Error::Status(404, _)) => Ok(vec![]),
        Err(e) => Err(e.to_string()),
    }
}

fn get(kind: Kind, name: &str, size: u64) -> Result<Vec<u8>, String> {
    let r = agent().get(&format!("https://raw.githubusercontent.com/{REPO}/master/scenes/{}/{}", kind.folder(), escape(name))).call().map_err(|e| e.to_string())?;
    let mut b = Vec::new();
    r.into_reader().take(size + 1).read_to_end(&mut b).map_err(|e| e.to_string())?;
    Ok(b)
}

fn dir(h: &AppHandle) -> Result<PathBuf, String> { Ok(h.path().app_data_dir().map_err(|e| e.to_string())?.join("scenes")) }

#[tauri::command]
pub async fn wallnet_list(h: AppHandle) -> Result<Vec<Wall>, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(walls(&dir(&h)?).0)).await.map_err(|e| e.to_string())?
}

/// Looks on GitHub and downloads what is new. Stops between two files when a game starts.
#[tauri::command]
pub async fn wallnet_look(h: AppHandle) -> Result<Looked, String> {
    static BUSY: AtomicBool = AtomicBool::new(false);
    if BUSY.swap(true, Ordering::SeqCst) { return Err("Already looking for new wallpapers".into()) }
    let r = tauri::async_runtime::spawn_blocking(move || {
        let d = dir(&h)?;
        let playing = || h.state::<std::sync::Mutex<crate::App>>().lock().map(|a| !a.runs.is_empty()).unwrap_or(false);
        let (new, left) = sync(&d, list, get, playing).map_err(|e| { eprintln!("wallpapers: {e}"); "GitHub could not be reached. The wallpapers already here stay.".to_string() })?;
        let (all, newer_app) = walls(&d);
        Ok(Looked { new, all: all.len(), newer_app, left })
    }).await.map_err(|e| e.to_string());
    BUSY.store(false, Ordering::SeqCst);
    r?
}

#[tauri::command]
pub async fn wallnet_image(h: AppHandle, id: String, small: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || image(&dir(&h)?, &id, small)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn wallnet_code(h: AppHandle, id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let code = std::fs::read_to_string(find(&dir(&h)?, &id, &["js"]).ok_or("That wallpaper is not here")?).map_err(|e| e.to_string())?;
        if head(&code).kit > KIT { return Err("That wallpaper needs a newer version of Obsydyn".into()) }
        Ok(code)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn remote(name: &str, b: &[u8]) -> Remote { Remote { name: name.into(), size: b.len() as u64, sha: git_sha(b), what: "file".into() } }
    const CODE: &[u8] = b"// {\"kit\":1,\"names\":{\"en\":\"Waterfall\",\"de\":\"Wasserfall\"}}\nmodule.exports={}";

    #[test]
    fn nobody_asks_tauri_for_the_state_of_a_state() {
        // `Shared` is already `State<Mutex<App>>`: `state::<Shared>()` compiles and panics when it runs
        for f in std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/src")).unwrap().flatten() {
            let Ok(text) = std::fs::read_to_string(f.path()) else { continue };
            for (n, line) in text.lines().enumerate() {
                let bad = line.split("state::<").skip(1).any(|r| r.split(">(").next().is_some_and(|ty| ty.ends_with("Shared") || ty.contains("Shared<")));
                assert!(!bad || line.contains("`state::<"), "{}:{}", f.path().display(), n + 1);
            }
        }
    }

    #[test]
    fn the_checksum_is_the_one_git_uses() { assert_eq!(git_sha(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a") }

    #[test]
    fn new_files_arrive_changed_ones_are_replaced_and_removed_ones_go() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("scenes");
        let run = |files: Vec<(Kind, &'static str, &'static [u8])>| {
            let f = files.clone();
            sync(&d, move |k| Ok(files.iter().filter(|x| x.0 == k).map(|x| remote(x.1, x.2)).collect()),
                move |k, n, _| f.iter().find(|x| x.0 == k && x.1 == n).map(|x| x.2.to_vec()).ok_or("no".into()), || false).map(|r| r.0)
        };
        assert_eq!(run(vec![(Kind::Pictures, "My_lake.jpg", b"one"), (Kind::Live, "fall.js", CODE)]), Ok(2));
        let (w, _) = walls(&d);
        assert_eq!(w.iter().map(|w| (w.id.as_str(), w.name.as_str(), w.live)).collect::<Vec<_>>(), [("live/fall", "Waterfall", true), ("pictures/My_lake", "My lake", false)]);
        assert_eq!(run(vec![(Kind::Pictures, "My_lake.jpg", b"one"), (Kind::Live, "fall.js", CODE)]), Ok(0), "nothing is loaded twice");
        assert_eq!(run(vec![(Kind::Pictures, "My_lake.jpg", b"two")]), Ok(1));
        assert_eq!(walls(&d).0.len(), 1);
        assert_eq!(std::fs::read(find(&d, "pictures/My_lake", &["jpg"]).unwrap()).unwrap(), b"two");
        assert_eq!(std::fs::read_dir(&d).unwrap().count(), 2, "one picture and the index");
    }

    #[test]
    fn no_connection_or_a_broken_file_changes_nothing() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path();
        sync(d, |k| Ok(if k == Kind::Live { vec![remote("a.js", CODE)] } else { vec![] }), |_, _, _| Ok(CODE.to_vec()), || false).unwrap();
        assert!(sync(d, |k| if k == Kind::Live { Err("offline".into()) } else { Ok(vec![]) }, |_, _, _| Err("offline".into()), || false).is_err());
        assert_eq!(walls(d).0.len(), 1);
        // half a download, and a game that starts in between
        assert_eq!(sync(d, |k| Ok(if k == Kind::Live { vec![remote("a.js", b"newer")] } else { vec![] }), |_, _, _| Ok(b"new".to_vec()), || false), Ok((0, 1)));
        assert_eq!(sync(d, |k| Ok(if k == Kind::Live { vec![remote("a.js", b"newer")] } else { vec![] }), |_, _, _| Ok(b"newer".to_vec()), || true), Ok((0, 1)));
        assert_eq!(walls(d).0.len(), 1);
    }

    #[test]
    fn only_plain_names_and_known_types_are_taken() {
        let ok = |k, n: &str| wanted(k, &remote(n, b"x"));
        assert!(ok(Kind::Pictures, "Meer bei Nacht.JPG") && ok(Kind::Live, "fall.js") && ok(Kind::Live, "fall.jpg"));
        for n in ["../x.jpg", "a\\b.png", ".x.jpg", "x.exe", "x.svg", "x", "C:x.png"] { assert!(!ok(Kind::Pictures, n), "{n}") }
        for n in ["a b.js", "x.html", "x.png"] { assert!(!ok(Kind::Live, n), "{n}") }
        let mut big = remote("x.js", b"x"); big.size = CODE_MAX + 1;
        assert!(!wanted(Kind::Live, &big));
        let mut link = remote("x.js", b"x"); link.what = "symlink".into();
        assert!(!wanted(Kind::Live, &link));
        let mut sha = remote("x.js", b"x"); sha.sha = "../../../../../../../../../../../../evil".into();
        assert!(!wanted(Kind::Live, &sha));
    }

    #[test]
    fn a_landscape_for_a_newer_engine_waits() {
        let t = tempfile::tempdir().unwrap();
        let code: &[u8] = b"// {\"kit\":2,\"names\":{\"en\":\"X\"}}\n";
        sync(t.path(), |k| Ok(if k == Kind::Live { vec![remote("x.js", code)] } else { vec![] }), |_, _, _| Ok(code.to_vec()), || false).unwrap();
        assert_eq!(walls(t.path()), (vec![], 1));
        assert_eq!(head("no head at all").kit, u32::MAX);
    }

    #[test]
    fn names_with_spaces_and_umlauts_get_a_proper_address() { assert_eq!(escape("Grüne Wiese.jpg"), "Gr%C3%BCne%20Wiese.jpg") }
}
