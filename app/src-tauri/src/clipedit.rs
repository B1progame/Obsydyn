//! Cutting a clip and handing one to the paired phone. The interface only ever names a clip by its id,
//! never by a path, and the original file is only read.

use serde::Serialize;
use serde_json::{json, Value};
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{Request, Response};

#[derive(Serialize, Clone)]
pub struct Clip { pub id: String, pub name: String, pub ts: u64, pub bytes: u64 }

/// Obsydyn's own clips, and on Windows the ones Game Bar saved.
fn roots() -> Vec<PathBuf> {
    let mut v = vec![crate::clip::folder()];
    #[cfg(windows)]
    if let Some(h) = std::env::var_os("USERPROFILE") { v.push(PathBuf::from(h).join("Videos").join("Captures")) }
    v
}

fn id_of(p: &Path) -> String {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    p.hash(&mut h);
    format!("{:016x}", h.finish())
}

fn scan(roots: &[PathBuf]) -> Vec<(Clip, PathBuf)> {
    let mut v: Vec<(Clip, PathBuf)> = roots.iter().flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten()).filter_map(|e| {
        let p = e.path();
        let n = e.file_name().to_string_lossy().to_string();
        if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("mp4")) || n.ends_with(".part.mp4") { return None }
        let m = e.metadata().ok().filter(|m| m.is_file())?;
        let ts = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
        Some((Clip { id: id_of(&p), name: n, ts, bytes: m.len() }, p))
    }).collect();
    v.sort_by(|a, b| b.0.ts.cmp(&a.0.ts));
    v
}

fn find(id: &str) -> Option<(Clip, PathBuf)> { scan(&roots()).into_iter().find(|(c, _)| c.id == id) }

/// "Name cut.mp4", then "Name cut 2.mp4": a file that exists is never written over.
fn new_name(dir: &Path, original: &Path) -> String {
    let stem = original.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Clip".into());
    (1..).map(|i| if i == 1 { format!("{stem} cut.mp4") } else { format!("{stem} cut {i}.mp4") }).find(|n| !dir.join(n).exists()).unwrap_or_default()
}

/// Writes the part from `start` to `end` (milliseconds) of `src` into `dir` and returns the new file.
pub fn trim_file(src: &Path, dir: &Path, start: u64, end: u64) -> Result<PathBuf, String> {
    if end < start.saturating_add(500) { return Err("The part is too short".into()) }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let name = new_name(dir, src);
    // written under another name first, so a failed cut never looks like a clip
    let part = format!("{}.part.mp4", name.trim_end_matches(".mp4"));
    let tmp = dir.join(&part);
    let _ = std::fs::remove_file(&tmp);
    if let Err(e) = cut(src, dir, &part, start, end) { let _ = std::fs::remove_file(&tmp); return Err(e) }
    let out = dir.join(&name);
    std::fs::rename(&tmp, &out).map_err(|e| e.to_string())?;
    Ok(out)
}

/// Windows cuts with its own media engine (Windows.Media.Editing), nothing extra is needed.
#[cfg(windows)]
fn cut(src: &Path, dir: &Path, name: &str, start: u64, end: u64) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Foundation::TimeSpan;
    use windows::Media::Editing::{MediaClip, MediaComposition, MediaTrimmingPreference};
    use windows::Media::Transcoding::TranscodeFailureReason;
    use windows::Storage::{CreationCollisionOption, StorageFile, StorageFolder};
    let e = |x: windows::core::Error| format!("Windows could not cut this clip: {}", x.message());
    let win = |p: &Path| HSTRING::from(p.to_string_lossy().replace('/', "\\"));
    let file = StorageFile::GetFileFromPathAsync(&win(src)).map_err(e)?.join().map_err(e)?;
    let clip = MediaClip::CreateFromFileAsync(&file).map_err(e)?.join().map_err(e)?;
    let total = clip.OriginalDuration().map_err(e)?.Duration;
    let (from, to) = ((start as i64) * 10_000, ((end as i64) * 10_000).min(total));
    if from >= to { return Err("The part is too short".into()) }
    clip.SetTrimTimeFromStart(TimeSpan { Duration: from }).map_err(e)?;
    clip.SetTrimTimeFromEnd(TimeSpan { Duration: total - to }).map_err(e)?;
    let comp = MediaComposition::new().map_err(e)?;
    comp.Clips().map_err(e)?.Append(&clip).map_err(e)?;
    let folder = StorageFolder::GetFolderFromPathAsync(&win(dir)).map_err(e)?.join().map_err(e)?;
    let out = folder.CreateFileAsync(&HSTRING::from(name), CreationCollisionOption::FailIfExists).map_err(e)?.join().map_err(e)?;
    let why = comp.RenderToFileWithTrimmingPreferenceAsync(&out, MediaTrimmingPreference::Precise).map_err(e)?.join().map_err(e)?;
    if why != TranscodeFailureReason::None { return Err("Windows could not cut this clip".into()) }
    Ok(())
}

/// Linux uses an ffmpeg that is already installed; Obsydyn does not fetch one.
#[cfg(not(windows))]
fn cut(src: &Path, dir: &Path, name: &str, start: u64, end: u64) -> Result<(), String> {
    let s = |ms: u64| format!("{:.3}", ms as f64 / 1000.0);
    let ok = obsydyn_core::host::command("ffmpeg").args(["-n", "-loglevel", "error", "-ss", &s(start), "-i"]).arg(src)
        .args(["-t", &s(end - start), "-c", "copy"]).arg(dir.join(name)).status().map_err(|e| e.to_string())?.success();
    if ok { Ok(()) } else { Err("ffmpeg could not cut this clip".into()) }
}

/// Why clips cannot be cut here, or nothing when they can.
#[tauri::command(async)]
pub fn clip_trim_missing() -> Option<String> {
    #[cfg(windows)]
    return None;
    #[cfg(not(windows))]
    {
        let has = std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join("ffmpeg").is_file()));
        (!has).then(|| "Cutting needs ffmpeg, which is not installed on this PC.".into())
    }
}

#[tauri::command]
pub async fn clip_library() -> Vec<Clip> {
    tauri::async_runtime::spawn_blocking(|| scan(&roots()).into_iter().map(|x| x.0).collect()).await.unwrap_or_default()
}

#[tauri::command]
pub async fn clip_trim(id: String, start_ms: u64, end_ms: u64) -> Result<Clip, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (_, src) = find(&id).ok_or("That clip is not there any more")?;
        let out = trim_file(&src, &crate::clip::folder(), start_ms, end_ms)?;
        find(&id_of(&out)).map(|x| x.0).ok_or_else(|| "The new clip was not written".to_string())
    }).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- to the phone

struct Offer { token: String, profile: i64, name: String, shown: bool }
static OFFER: Mutex<Option<Offer>> = Mutex::new(None);

#[derive(Serialize)]
pub struct Sent { pub qr: String, pub url: String, pub name: String, pub secs: u64 }

/// Offers one clip to the phones joined as this profile. The answer's address is the usual phone page,
/// for a phone that is not joined yet.
#[tauri::command]
pub async fn clip_send(app: tauri::AppHandle, id: String, profile: i64) -> Result<Sent, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (c, path) = find(&id).ok_or("That clip is not there any more")?;
        let page = crate::phone::start(app)?;
        let (token, _) = crate::share::create_bound(&path.to_string_lossy())?;
        *OFFER.lock().map_err(|e| e.to_string())? = Some(Offer { token, profile, name: c.name.clone(), shown: false });
        Ok(Sent { qr: page.qr, url: page.url, name: c.name, secs: crate::share::LIFE.as_secs() })
    }).await.map_err(|e| e.to_string())?
}

/// "waiting" (no phone has it yet), "offered", or "done" (downloaded or expired).
#[tauri::command(async)]
pub fn clip_send_state() -> &'static str {
    match OFFER.lock().ok().as_deref() {
        Some(Some(o)) if crate::share::alive(&o.token) => if o.shown { "offered" } else { "waiting" },
        _ => "done",
    }
}

/// Takes the offer back.
#[tauri::command(async)]
pub fn clip_send_stop() { if let Ok(mut o) = OFFER.lock() { *o = None } }

/// What a joined phone is told when the offer for its profile changes. Guests never get one.
pub fn phone_message(account: Option<i64>, seen: &mut String) -> Option<Value> {
    let mut o = OFFER.lock().ok()?;
    let mine = o.as_mut().filter(|o| account == Some(o.profile) && crate::share::alive(&o.token));
    let token = mine.as_ref().map(|o| o.token.clone()).unwrap_or_default();
    if token == *seen { return None }
    *seen = token.clone();
    Some(match mine { Some(o) => { o.shown = true; json!({ "t": "file", "token": token, "name": o.name }) } None => json!({ "t": "file", "token": "" }) })
}

/// Whether the phone route may still hand this token out (an offer that was taken back may not).
pub fn offered(token: &str) -> bool { OFFER.lock().is_ok_and(|o| o.as_ref().is_some_and(|o| o.token == token)) }

// ---------------------------------------------------------------- preview

/// "bytes=a-b" of a file of `len` bytes, at most `most` bytes of it.
fn range(header: &str, len: u64, most: u64) -> Option<(u64, u64)> {
    let (a, b) = header.strip_prefix("bytes=")?.split(',').next()?.split_once('-')?;
    let (from, to) = match (a.trim().parse::<u64>(), b.trim().parse::<u64>()) {
        (Ok(a), Ok(b)) => (a, b),
        (Ok(a), Err(_)) => (a, len.saturating_sub(1)),
        (Err(_), Ok(n)) => (len.saturating_sub(n), len.saturating_sub(1)),
        _ => return None,
    };
    (from < len && from <= to).then(|| (from, to.min(len - 1).min(from + most - 1)))
}

/// `clip://<id>`: the video of one listed clip, in pieces, for the trim view's preview.
pub fn preview(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let no = |code: u16| Response::builder().status(code).body(Vec::new()).unwrap_or_default();
    let id = req.uri().path().trim_matches('/');
    let Some((c, path)) = find(id) else { return no(404) };
    let asked = req.headers().get("range").and_then(|v| v.to_str().ok());
    let Some((from, to)) = range(asked.unwrap_or("bytes=0-"), c.bytes, 2 << 20) else { return no(416) };
    let mut buf = vec![0; (to - from + 1) as usize];
    if std::fs::File::open(&path).and_then(|mut f| { f.seek(SeekFrom::Start(from))?; f.read_exact(&mut buf) }).is_err() { return no(404) }
    Response::builder().status(206).header("Content-Type", "video/mp4").header("Accept-Ranges", "bytes")
        .header("Content-Range", format!("bytes {from}-{to}/{}", c.bytes)).header("Content-Length", buf.len()).body(buf).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("obsydyn-clipedit-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn only_videos_are_listed_and_the_id_is_not_a_path() {
        let d = temp("list");
        for n in ["a.mp4", "b.txt", "c.part.mp4"] { std::fs::write(d.join(n), b"x").unwrap() }
        let v = scan(&[d.clone()]);
        assert_eq!(v.iter().map(|x| x.0.name.as_str()).collect::<Vec<_>>(), ["a.mp4"]);
        assert!(v[0].0.id.len() == 16 && v[0].0.id.chars().all(|c| c.is_ascii_hexdigit()));
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn a_new_name_never_hits_an_existing_file() {
        let d = temp("name");
        assert_eq!(new_name(&d, Path::new("Race.mp4")), "Race cut.mp4");
        std::fs::write(d.join("Race cut.mp4"), b"x").unwrap();
        assert_eq!(new_name(&d, Path::new("Race.mp4")), "Race cut 2.mp4");
        std::fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn ranges_stay_inside_the_file() {
        assert_eq!(range("bytes=0-", 100, 10), Some((0, 9)));
        assert_eq!(range("bytes=90-200", 100, 50), Some((90, 99)));
        assert_eq!(range("bytes=-5", 100, 50), Some((95, 99)));
        assert_eq!(range("bytes=100-", 100, 50), None);
        assert_eq!(range("items=0-1", 100, 50), None);
    }

    #[test]
    fn a_guest_and_another_profile_hear_nothing() {
        let mut seen = String::new();
        assert!(phone_message(None, &mut seen).is_none());
        assert!(phone_message(Some(-42), &mut seen).is_none());
    }

    /// The real cut, with the input made by an ffmpeg that happens to be installed; skipped without one.
    #[test]
    fn a_cut_is_a_new_file_and_the_original_stays() {
        let d = temp("cut");
        let src = d.join("in.mp4");
        let made = std::process::Command::new("ffmpeg").args(["-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=30", "-t", "4", "-pix_fmt", "yuv420p", "-c:v", "libx264"]).arg(&src).status();
        if !made.is_ok_and(|s| s.success()) { eprintln!("cut test skipped: no ffmpeg"); return }
        let before = std::fs::read(&src).unwrap();
        let out = trim_file(&src, &d, 1000, 3000).unwrap();
        assert_eq!(out.file_name().unwrap(), "in cut.mp4");
        assert!(std::fs::metadata(&out).unwrap().len() > 1000);
        assert_eq!(std::fs::read(&src).unwrap(), before);
        assert!(trim_file(&src, &d, 1000, 1100).is_err());
        std::fs::remove_dir_all(d).unwrap();
    }
}
