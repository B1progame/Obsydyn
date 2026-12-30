//! Real screenshots: the whole screen saved as PNG in Pictures/Obsydyn, with a small copy for the
//! gallery. Obsydyn hides itself for the moment of the capture, so the game is what is saved.

use base64::Engine;
use serde::Serialize;
use std::path::{Path, PathBuf};

fn home_dir() -> PathBuf { std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default() }

/// The real Pictures folder: Windows' known folder (also where OneDrive moved it), on Linux the XDG one.
pub fn pictures_dir() -> PathBuf {
    #[cfg(windows)]
    {
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::UI::Shell::{FOLDERID_Pictures, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
        let k = unsafe {
            SHGetKnownFolderPath(&FOLDERID_Pictures, KF_FLAG_DEFAULT, None).ok().and_then(|p| { let s = p.to_string().ok(); CoTaskMemFree(Some(p.0 as *const _)); s })
        };
        if let Some(k) = k.filter(|k| !k.is_empty()) { return PathBuf::from(k) }
    }
    let home = home_dir();
    #[cfg(not(windows))]
    {
        let cfg = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config"));
        if let Some(p) = pictures_from_user_dirs(&std::fs::read_to_string(cfg.join("user-dirs.dirs")).unwrap_or_default(), &home) { return p }
    }
    home.join("Pictures")
}

/// `XDG_PICTURES_DIR` from `user-dirs.dirs`; a folder set to the home itself means "not set up".
#[allow(dead_code)]
pub(crate) fn pictures_from_user_dirs(text: &str, home: &Path) -> Option<PathBuf> {
    text.lines().find_map(|l| {
        let (k, v) = l.trim().split_once('=')?;
        if k != "XDG_PICTURES_DIR" { return None }
        let v = v.trim().trim_matches('"');
        let p = match v.strip_prefix("$HOME") { Some(r) => home.join(r.trim_start_matches('/')), None => PathBuf::from(v) };
        (p.has_root() && p != home).then_some(p)
    })
}

/// Where captures go first: Pictures/Obsydyn.
pub fn folder() -> PathBuf {
    if let Some(d) = std::env::var_os("OBSYDYN_CAPTURES") { return PathBuf::from(d) }
    pictures_dir().join("Obsydyn")
}

/// Where captures go when Pictures refuses (Windows' Controlled folder access allows only listed programs there):
/// a folder of Obsydyn's own in the user's profile, which that protection does not cover.
pub fn fallback_folder() -> PathBuf {
    if let Some(d) = std::env::var_os("OBSYDYN_CAPTURES_FALLBACK") { return PathBuf::from(d) }
    home_dir().join("Obsydyn").join("Captures")
}

/// Both capture folders (the second only when it differs).
pub fn folders() -> Vec<PathBuf> {
    let (a, b) = (folder(), fallback_folder());
    if a == b { vec![a] } else { vec![a, b] }
}

/// Whether `p` lies directly in one of the capture folders (or in `sub` inside one).
pub(crate) fn in_folders(p: &Path, sub: Option<&str>) -> bool {
    folders().iter().any(|f| p.parent() == Some(sub.map(|s| f.join(s)).unwrap_or_else(|| f.clone()).as_path()))
}

/// Writes `bytes` as `name` in `sub` (or the folder itself) of Pictures/Obsydyn; when that fails for any reason, in the fallback folder.
/// Returns the file and whether the fallback was used.
pub(crate) fn write_capture(sub: Option<&str>, name: &str, bytes: &[u8], thumb: Option<&[u8]>) -> Result<(PathBuf, bool), String> {
    write_in_roots(&folders(), sub, name, bytes, thumb)
}

fn write_in_roots(roots: &[PathBuf], sub: Option<&str>, name: &str, bytes: &[u8], thumb: Option<&[u8]>) -> Result<(PathBuf, bool), String> {
    let mut first = String::new();
    for (i, root) in roots.iter().cloned().enumerate() {
        let dir = sub.map(|s| root.join(s)).unwrap_or(root);
        let path = dir.join(name);
        let r = std::fs::create_dir_all(&dir)
            .and_then(|_| std::fs::write(&path, bytes))
            .and_then(|_| match thumb { Some(t) => { std::fs::create_dir_all(dir.join(".thumbs"))?; std::fs::write(thumb_path(&path), t) } None => Ok(()) });
        match r {
            Ok(()) => { if i > 0 { FELL_BACK.store(true, std::sync::atomic::Ordering::Relaxed) } return Ok((path, i > 0)) }
            Err(e) => { let _ = std::fs::remove_file(&path); if first.is_empty() { first = e.to_string() } }
        }
    }
    Err(first)
}

static FELL_BACK: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// What to tell the person about where a capture was saved: one calm sentence and the folder to open.
/// None when it is in the normal Pictures folder.
#[derive(Serialize)]
pub struct SavedNote { pub message: String, pub folder: String }

pub fn saved_note(path: &str) -> Option<SavedNote> {
    let p = Path::new(path);
    let fb = fallback_folder();
    if folder() == fb || !(p.starts_with(&fb)) { return None }
    let dir = p.parent().unwrap_or(&fb);
    Some(SavedNote { message: format!("Saved to {}. Windows protection does not let Obsydyn write to Pictures, so this folder is used instead.", dir.display()), folder: dir.display().to_string() })
}

#[derive(Serialize)]
pub struct Shot {
    pub path: String,
    /// small PNG as a data URL, for the gallery
    pub thumb: String,
    pub title: String,
    /// Unix milliseconds
    pub ts: u64,
}

pub(crate) fn safe(title: &str) -> String {
    let t: String = title.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' { c } else { ' ' }).collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() { "Screenshot".into() } else { t }
}

pub(crate) fn encode(w: u32, h: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut wr = enc.write_header().ok()?;
        wr.write_image_data(rgba).ok()?;
    }
    Some(out)
}

/// A box-filtered copy at most `max` pixels wide.
pub(crate) fn shrink(w: u32, h: u32, rgba: &[u8], max: u32) -> (u32, u32, Vec<u8>) {
    let f = (w + max - 1) / max;
    let f = f.max(1);
    let (tw, th) = (w / f, h / f);
    let mut out = vec![0u8; (tw * th * 4) as usize];
    for y in 0..th {
        for x in 0..tw {
            let mut acc = [0u32; 4];
            for dy in 0..f {
                for dx in 0..f {
                    let i = (((y * f + dy) * w + x * f + dx) * 4) as usize;
                    for k in 0..4 { acc[k] += rgba[i + k] as u32 }
                }
            }
            let o = ((y * tw + x) * 4) as usize;
            for k in 0..4 { out[o + k] = (acc[k] / (f * f)) as u8 }
        }
    }
    (tw, th, out)
}

fn thumb_path(p: &Path) -> PathBuf {
    p.parent().unwrap_or(Path::new(".")).join(".thumbs").join(p.file_name().unwrap_or_default())
}

/// Saves the image and its gallery copy; returns the saved file.
fn save(title: &str, w: u32, h: u32, rgba: &[u8]) -> Result<PathBuf, String> {
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let name = format!("{} {}.png", safe(title), ms);
    let (tw, th, small) = shrink(w, h, rgba, 480);
    let thumb = encode(tw, th, &small);
    write_capture(None, &name, &encode(w, h, rgba).ok_or("could not encode the image")?, thumb.as_deref()).map(|x| x.0)
}

#[cfg(windows)]
pub fn grab(title: &str) -> Result<PathBuf, String> {
    use windows::Win32::Graphics::Gdi::*;
    use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN};
    unsafe {
        // the main screen, where games run full screen
        let (x, y) = (0, 0);
        let (w, h) = (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
        if w <= 0 || h <= 0 { return Err("no screen found".into()) }
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, HGDIOBJ(bmp.0));
        let ok = BitBlt(mem, 0, 0, w, h, Some(screen), x, y, SRCCOPY | CAPTUREBLT).is_ok();
        SelectObject(mem, old);
        let mut px = vec![0u8; (w * h * 4) as usize];
        let mut bi = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
        let lines = GetDIBits(mem, bmp, 0, h as u32, Some(px.as_mut_ptr() as *mut _), &mut bi, DIB_RGB_COLORS);
        let _ = DeleteObject(HGDIOBJ(bmp.0));
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        if !ok || lines == 0 { return Err("the screen could not be read".into()) }
        for c in px.chunks_mut(4) { c.swap(0, 2); c[3] = 255 }
        save(title, w as u32, h as u32, &px)
    }
}

/// Linux: Spectacle (KDE, Bazzite) or grim (wlroots), whichever is there; then reads the file back.
/// Where a screenshot tool writes its picture for Obsydyn to read. In the Flatpak the tool runs on the host, whose
/// `/tmp` the sandbox can not see: the app's cache folder has the same path on both sides.
#[cfg_attr(windows, allow(dead_code))]
pub(crate) fn exchange_file(name: &str) -> PathBuf {
    let dir = exchange_dir(obsydyn_core::host::in_flatpak(), std::env::var_os("XDG_CACHE_HOME"), std::env::var_os("HOME"), std::env::temp_dir());
    let _ = std::fs::create_dir_all(&dir);
    dir.join(name)
}

#[cfg_attr(windows, allow(dead_code))]
fn exchange_dir(flatpak: bool, cache: Option<std::ffi::OsString>, home: Option<std::ffi::OsString>, temp: PathBuf) -> PathBuf {
    if !flatpak { return temp }
    cache.filter(|c| !c.is_empty()).map(PathBuf::from).or_else(|| home.map(|h| PathBuf::from(h).join(".cache"))).unwrap_or(temp)
}

// gamescope has no screenshot program of the desktop's: saying one is missing would send the person looking for it
#[cfg(not(windows))]
fn no_tool() -> &'static str {
    #[cfg(target_os = "linux")]
    if crate::gamebar_linux::in_gamescope() { return "Obsydyn cannot take screenshots in console mode. Steam's own screenshot shortcut works there." }
    "No screenshot tool found (Spectacle or grim)"
}

#[cfg(not(windows))]
pub fn grab(title: &str) -> Result<PathBuf, String> {
    let tmp = exchange_file("obsydyn-shot.png");
    let _ = std::fs::remove_file(&tmp);
    let t = tmp.to_string_lossy().to_string();
    let tries: [(&str, Vec<&str>); 3] = [("spectacle", vec!["-b", "-n", "-f", "-o", &t]), ("grim", vec![&t]), ("gnome-screenshot", vec!["-f", &t])];
    // Flatpak's helper on the host does not always have the screen
    let env = obsydyn_core::host::screen_env();
    for (prog, args) in tries {
        if obsydyn_core::host::command_in(prog, &args, None, &env).status().map(|s| s.success()).unwrap_or(false) && tmp.is_file() { break }
    }
    let file = std::fs::File::open(&tmp).map_err(|_| no_tool().to_string())?;
    // open files stay readable: nothing is left behind, whatever fails from here
    let _ = std::fs::remove_file(&tmp);
    let mut dec = png::Decoder::new(std::io::BufReader::new(file));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
    let mut r = dec.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; r.output_buffer_size().unwrap_or(0)];
    let info = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    let rgba: Vec<u8> = match info.color_type {
        png::ColorType::Rgba => buf[..info.buffer_size()].to_vec(),
        png::ColorType::Rgb => buf[..info.buffer_size()].chunks(3).flat_map(|c| [c[0], c[1], c[2], 255]).collect(),
        _ => return Err("unexpected screenshot format".into()),
    };
    save(title, info.width, info.height, &rgba)
}

fn title_of(p: &Path) -> (String, u64) {
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    match stem.rsplit_once(' ') {
        Some((t, ms)) if ms.chars().all(|c| c.is_ascii_digit()) => (t.to_string(), ms.parse().unwrap_or(0)),
        _ => {
            let ms = std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
            (stem, ms)
        }
    }
}

/// Every screenshot in Pictures/Obsydyn and in the fallback folder, newest first.
pub fn list() -> Vec<Shot> {
    let mut v: Vec<Shot> = folders().into_iter().flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>()).filter(|p| p.extension().map_or(false, |x| x.eq_ignore_ascii_case("png"))).map(|p| {
        let (title, ts) = title_of(&p);
        let thumb = std::fs::read(thumb_path(&p)).map(|b| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b))).unwrap_or_default();
        Shot { path: p.to_string_lossy().into(), thumb, title, ts }
    }).collect();
    v.sort_by(|a, b| b.ts.cmp(&a.ts));
    v
}

/// Every capture without its picture: (path, title, Unix milliseconds). Cheap, for matching them to plays.
pub(crate) fn index_light() -> Vec<(String, String, u64)> {
    folders().into_iter().flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>())
        .filter(|p| p.extension().map_or(false, |x| x.eq_ignore_ascii_case("png")))
        .map(|p| { let (t, ts) = title_of(&p); (p.to_string_lossy().into(), t, ts) }).collect()
}

/// The small gallery copy of one capture as a data URL (empty when there is none).
pub(crate) fn thumb_data(path: &str) -> String {
    std::fs::read(thumb_path(Path::new(path))).map(|b| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b))).unwrap_or_default()
}

/// The full image as a data URL, for the viewer. Only files inside the capture folders.
pub fn image(path: &str) -> Result<String, String> {
    let p = PathBuf::from(path);
    if !in_folders(&p, None) { return Err("not a capture".into()) }
    let b = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))
}

/// Moves a capture to the recycle bin's equivalent: deletes the file and its gallery copy.
pub fn delete(path: &str) -> Result<(), String> {
    let p = PathBuf::from(path);
    if !in_folders(&p, None) { return Err("not a capture".into()) }
    let _ = std::fs::remove_file(thumb_path(&p));
    std::fs::remove_file(&p).map_err(|e| e.to_string())
}

/// Writes the Obsydyn Wrapped card (a PNG as a data URL, drawn by the interface) into `dir` as
/// "Obsydyn Wrapped <year> <ms>.png", the same name shape as a screenshot so the gallery lists it.
pub(crate) fn save_card_in(dir: &Path, year: u32, kind: &str, data_url: &str) -> Result<PathBuf, String> {
    let bytes = card_bytes(data_url)?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(card_name(year, kind));
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

fn card_bytes(data_url: &str) -> Result<Vec<u8>, String> {
    let b64 = data_url.strip_prefix("data:image/png;base64,").ok_or("that is not a PNG picture")?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    if bytes.len() < 16 || bytes.len() > 16_000_000 || &bytes[1..4] != b"PNG" { return Err("that is not a PNG picture".into()) }
    Ok(bytes)
}

/// "Obsydyn Wrapped 2026 Poster.png"; year 0 (all the time so far) reads "All time", never "0". The kind keeps letters, digits and spaces only.
fn card_name(year: u32, kind: &str) -> String {
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let when = if year == 0 { "All time".to_string() } else { year.to_string() };
    let kind: String = kind.chars().filter(|c| c.is_ascii_alphanumeric() || *c == ' ').collect::<String>().trim().to_string();
    if kind.is_empty() { format!("Obsydyn Wrapped {when} {ms}.png") } else { format!("Obsydyn Wrapped {when} {kind}.png") }
}

/// Saves the card in Pictures/Obsydyn, or in the fallback folder when Pictures refuses.
pub fn save_card(year: u32, kind: &str, data_url: &str) -> Result<PathBuf, String> {
    write_capture(None, &card_name(year, kind), &card_bytes(data_url)?, None).map(|x| x.0)
}

#[cfg(test)]
mod tests {

    #[test]
    fn a_flatpak_exchanges_pictures_in_its_cache_not_in_tmp() {
        let tmp = std::path::PathBuf::from("/tmp");
        let dir = super::exchange_dir;
        assert_eq!(dir(false, Some("/c".into()), None, tmp.clone()), tmp);
        assert_eq!(dir(true, Some("/h/.var/app/x/cache".into()), None, tmp.clone()), std::path::PathBuf::from("/h/.var/app/x/cache"));
        assert_eq!(dir(true, None, Some("/h".into()), tmp), std::path::PathBuf::from("/h").join(".cache"));
    }
    use super::*;

    #[test]
    fn the_gallery_copy_is_small_and_keeps_the_colour() {
        let (w, h) = (1920u32, 1080u32);
        let px: Vec<u8> = (0..w * h).flat_map(|_| [200u8, 40, 10, 255]).collect();
        let (tw, th, small) = shrink(w, h, &px, 480);
        assert_eq!((tw, th), (480, 270));
        assert_eq!(&small[..4], &[200, 40, 10, 255]);
    }

    #[test]
    fn a_refused_pictures_folder_falls_back_and_both_are_safe_to_open() {
        let t = tempfile::tempdir().unwrap();
        // Pictures is "protected": its parent is a file, so nothing can be created there
        std::fs::write(t.path().join("blocked"), b"x").unwrap();
        let roots = vec![t.path().join("blocked/Obsydyn"), t.path().join("Obsydyn/Captures")];
        let (p, fell) = write_in_roots(&roots, None, "Obsydyn Wrapped 2026 1.png", b"\x89PNG\r\n\x1a\n0000", Some(b"thumb")).unwrap();
        assert!(fell && p.is_file() && p.starts_with(&roots[1]));
        assert!(thumb_path(&p).is_file());
        // the first folder works: no fallback
        let ok = vec![t.path().join("Pictures/Obsydyn"), roots[1].clone()];
        assert!(!write_in_roots(&ok, Some("Trophy moments"), "a.png", b"x", None).unwrap().1);
        // both blocked: the first error comes back
        assert!(write_in_roots(&[t.path().join("blocked/a"), t.path().join("blocked/b")], None, "a.png", b"x", None).is_err());
    }

    #[test]
    fn pictures_follow_the_xdg_setting() {
        let home = Path::new("/home/p");
        assert_eq!(pictures_from_user_dirs("XDG_PICTURES_DIR=\"$HOME/Bilder\"\n", home), Some(PathBuf::from("/home/p/Bilder")));
        assert_eq!(pictures_from_user_dirs("XDG_PICTURES_DIR=\"$HOME/\"\n", home), None);
    }

    #[test]
    fn names_carry_the_game_and_the_time() {
        assert_eq!(safe("Halo: MCC"), "Halo MCC");
        let (t, ms) = title_of(Path::new("C:/x/Halo MCC 1765000000000.png"));
        assert_eq!((t.as_str(), ms), ("Halo MCC", 1765000000000));
    }

    #[test]
    fn the_wrapped_card_is_saved_as_a_png_and_other_data_is_refused() {
        let d = std::env::temp_dir().join("obsydyn-wrapped-test");
        let _ = std::fs::remove_dir_all(&d);
        let png = base64::engine::general_purpose::STANDARD.encode([0x89, b'P', b'N', b'G', 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
        let p = save_card_in(&d, 2026, "Poster", &format!("data:image/png;base64,{png}")).unwrap();
        assert!(p.is_file());
        let (title, _) = title_of(&p);
        assert_eq!(title, "Obsydyn Wrapped 2026 Poster");
        assert!(save_card_in(&d, 2026, "Poster", "data:text/html;base64,PGh0bWw+").is_err());
        let junk = base64::engine::general_purpose::STANDARD.encode(b"this is not a picture at all");
        assert!(save_card_in(&d, 2026, "Poster", &format!("data:image/png;base64,{junk}")).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }
}
