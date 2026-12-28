//! The profile's own screensaver pictures. They come from a phone over the QR code (on the phone page's
//! server, with a token that only lets it add) or from files on this PC. Every picture is decoded and written
//! anew, so nothing but pixels is kept, and the PC chooses the names.
use base64::Engine;
use image::{ImageDecoder, ImageFormat, ImageReader};
use serde::Serialize;
use std::io::{Cursor, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::Manager;

pub const MAX_BYTES: usize = 25 * 1024 * 1024;
pub const MAX_PICTURES: usize = 200;
/// Longest side kept: enough for a 4K screen.
const MAX_SIDE: u32 = 3840;
/// Refused from the header alone, before anything is unpacked.
const MAX_PIXELS: u64 = 64_000_000;
const TOKEN_LIFE: Duration = Duration::from_secs(600);
const PAGE: &str = include_str!("pics.html");

struct Session { token: String, dir: PathBuf, until: Instant, added: usize, burst: f32, at: Instant }
static SESSION: Mutex<Option<Session>> = Mutex::new(None);
fn session() -> std::sync::MutexGuard<'static, Option<Session>> { SESSION.lock().unwrap_or_else(|e| e.into_inner()) }

#[derive(Debug, PartialEq)]
pub enum Refused { Token, Type, TooBig, TooMany, TooFast, Broken }
impl Refused {
    fn code(&self) -> (&'static str, &'static str) {
        match self {
            Refused::Token => ("403 Forbidden", "token"), Refused::Type => ("415 Unsupported Media Type", "type"),
            Refused::TooBig => ("413 Content Too Large", "big"), Refused::TooMany => ("409 Conflict", "full"),
            Refused::TooFast => ("429 Too Many Requests", "wait"), Refused::Broken => ("400 Bad Request", "broken"),
        }
    }
}

fn open_session(dir: PathBuf, now: Instant) -> String {
    let mut b = [0u8; 16];
    let _ = getrandom::getrandom(&mut b);
    let token: String = b.iter().map(|x| format!("{x:02x}")).collect();
    *session() = Some(Session { token: token.clone(), dir, until: now + TOKEN_LIFE, added: 0, burst: 40.0, at: now });
    token
}

/// The folder to add to, if this token is the open one and still alive.
fn check(s: &Option<Session>, token: &str, now: Instant) -> Result<PathBuf, Refused> {
    match s { Some(s) if !token.is_empty() && s.token == token && now < s.until => Ok(s.dir.clone()), _ => Err(Refused::Token) }
}

/// One upload allowed: 40 at once, then two a second.
fn take(s: &mut Session, now: Instant) -> bool {
    s.burst = (s.burst + now.saturating_duration_since(s.at).as_secs_f32() * 2.0).min(40.0);
    s.at = now;
    if s.burst < 1.0 { return false }
    s.burst -= 1.0;
    true
}

/// A name this module made itself: 16 hex digits and ".jpg". Anything else (paths, dots) is not a picture.
pub fn valid_name(n: &str) -> bool { n.strip_suffix(".jpg").is_some_and(|h| h.len() == 16 && h.bytes().all(|b| b.is_ascii_hexdigit())) }

fn names(dir: &Path) -> Vec<String> {
    let mut found: Vec<(std::time::SystemTime, String)> = std::fs::read_dir(dir).into_iter().flatten().flatten()
        .filter_map(|e| { let n = e.file_name().into_string().ok()?; valid_name(&n).then(|| (e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), n)) })
        .collect();
    found.sort();
    found.into_iter().map(|x| x.1).collect()
}

/// Checks, unpacks and writes one picture anew (the picture and its small preview). Returns its new name.
pub fn keep(dir: &Path, bytes: &[u8]) -> Result<String, Refused> {
    if bytes.len() > MAX_BYTES { return Err(Refused::TooBig) }
    if names(dir).len() >= MAX_PICTURES { return Err(Refused::TooMany) }
    let reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format().map_err(|_| Refused::Broken)?;
    if !matches!(reader.format(), Some(ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP)) { return Err(Refused::Type) }
    let mut reader = reader;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(384 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| Refused::Broken)?;
    let (w, h) = decoder.dimensions();
    if w == 0 || h == 0 || u64::from(w) * u64::from(h) > MAX_PIXELS { return Err(Refused::TooBig) }
    let turn = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut picture = image::DynamicImage::from_decoder(decoder).map_err(|_| Refused::Broken)?;
    picture.apply_orientation(turn);
    if picture.width() > MAX_SIDE || picture.height() > MAX_SIDE { picture = picture.resize(MAX_SIDE, MAX_SIDE, image::imageops::FilterType::CatmullRom) }
    let mut b = [0u8; 8];
    getrandom::getrandom(&mut b).map_err(|_| Refused::Broken)?;
    let name = format!("{}.jpg", b.iter().map(|x| format!("{x:02x}")).collect::<String>());
    std::fs::create_dir_all(dir).map_err(|_| Refused::Broken)?;
    write_jpeg(&dir.join(format!("{name}.small")), &picture.thumbnail(480, 480), 80)?;
    write_jpeg(&dir.join(&name), &picture, 90)?;
    Ok(name)
}

fn write_jpeg(to: &Path, picture: &image::DynamicImage, quality: u8) -> Result<(), Refused> {
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality).encode_image(&picture.to_rgb8()).map_err(|_| Refused::Broken)?;
    std::fs::write(to, out).map_err(|_| Refused::Broken)
}

/// The request from the phone, already known to come from the home network. Nothing can be read back:
/// there is the page, and adding one picture.
pub fn serve(stream: &mut TcpStream) {
    let (mut head, mut byte) = (Vec::new(), [0u8; 1]);
    while !head.ends_with(b"\r\n\r\n") {
        if head.len() > 8192 || !matches!(stream.read(&mut byte), Ok(1)) { return }
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head).to_string();
    let mut first = head.split_whitespace();
    let (method, path) = (first.next().unwrap_or(""), first.next().unwrap_or(""));
    let token = token_of(path);
    let now = Instant::now();
    let answer = |stream: &mut TcpStream, code: &str, kind: &str, body: &str| {
        let _ = write!(stream, "HTTP/1.1 {code}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}", body.len());
    };
    if method == "GET" && path.starts_with("/pics?") {
        return match check(&session(), token, now) {
            Ok(_) => answer(stream, "200 OK", "text/html; charset=utf-8", PAGE),
            Err(_) => answer(stream, "403 Forbidden", "text/plain; charset=utf-8", "Scan the QR code on the TV again."),
        };
    }
    if method != "POST" || !path.starts_with("/pics/add?") { return answer(stream, "404 Not Found", "text/plain", "") }
    let length = head.lines().find_map(|l| l.split_once(':').filter(|(k, _)| k.eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.trim().parse::<usize>().ok()));
    let result = (|| {
        let dir = {
            let mut s = session();
            let dir = check(&s, token, now)?;
            if !s.as_mut().is_some_and(|s| take(s, now)) { return Err(Refused::TooFast) }
            dir
        };
        let length = length.ok_or(Refused::Broken)?;
        if length > MAX_BYTES { return Err(Refused::TooBig) }
        let mut body = vec![0u8; length];
        stream.read_exact(&mut body).map_err(|_| Refused::Broken)?;
        keep(&dir, &body)?;
        if let Some(s) = session().as_mut() { s.added += 1 }
        Ok(names(&dir).len())
    })();
    // refused before the body was read: take it in first, or closing resets the connection and the phone never
    // gets to hear why (an expired code showed as a plain failure)
    if matches!(result, Err(Refused::Token | Refused::TooFast)) {
        let _ = std::io::copy(&mut std::io::Read::take(&mut *stream, length.unwrap_or(0).min(MAX_BYTES) as u64), &mut std::io::sink());
    }
    match result {
        Ok(n) => answer(stream, "200 OK", "application/json", &format!("{{\"ok\":true,\"count\":{n}}}")),
        Err(e) => { let (code, word) = e.code(); answer(stream, code, "application/json", &format!("{{\"ok\":false,\"why\":\"{word}\"}}")) }
    }
}

pub fn token_of(path: &str) -> &str { path.split(['?', '&']).find_map(|p| p.strip_prefix("t=")).unwrap_or("") }
/// Whether a request carries the open token (the phone server counts wrong ones).
pub fn knows(path: &str) -> bool { check(&session(), token_of(path), Instant::now()).is_ok() }

fn folder(app: &tauri::AppHandle, profile: i64) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("pictures").join(profile.to_string()))
}

/// A removed profile (or a guest who left) takes their pictures along.
pub fn remove_profile(app: &tauri::AppHandle, profile: i64) {
    if let Ok(dir) = folder(app, profile) { let _ = std::fs::remove_dir_all(dir); }
}

#[derive(Serialize)]
pub struct PicsCode { pub url: String, pub qr: String, pub minutes: u64 }

#[tauri::command(async)]
pub fn pics_open(app: tauri::AppHandle, profile: i64) -> Result<PicsCode, String> {
    let dir = folder(&app, profile)?;
    let phone = crate::phone::start(app)?;
    let base = phone.url.split("/?").next().unwrap_or_default().to_string();
    let url = format!("{base}/pics?t={}", open_session(dir, Instant::now()));
    Ok(PicsCode { qr: crate::phone::qr_svg(&url), url, minutes: TOKEN_LIFE.as_secs() / 60 })
}

#[tauri::command(async)]
pub fn pics_close() { *session() = None }

#[tauri::command(async)]
pub fn pics_list(app: tauri::AppHandle, profile: i64) -> Result<Vec<String>, String> { Ok(names(&folder(&app, profile)?)) }

#[tauri::command(async)]
pub fn pics_image(app: tauri::AppHandle, profile: i64, name: String, small: bool) -> Result<String, String> {
    if !valid_name(&name) { return Err("not a picture".into()) }
    let file = if small { format!("{name}.small") } else { name };
    let bytes = std::fs::read(folder(&app, profile)?.join(file)).map_err(|e| e.to_string())?;
    Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command(async)]
pub fn pics_delete(app: tauri::AppHandle, profile: i64, name: String) -> Result<(), String> {
    if !valid_name(&name) { return Err("not a picture".into()) }
    let dir = folder(&app, profile)?;
    let _ = std::fs::remove_file(dir.join(format!("{name}.small")));
    std::fs::remove_file(dir.join(name)).map_err(|e| e.to_string())
}

/// "Choose from this PC": the same checks and the same rewriting. Returns how many were added.
#[tauri::command(async)]
pub fn pics_add_files(app: tauri::AppHandle, profile: i64, paths: Vec<String>) -> Result<usize, String> {
    let dir = folder(&app, profile)?;
    Ok(paths.iter().filter(|p| std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() <= MAX_BYTES as u64))
        .filter(|p| std::fs::read(p).ok().is_some_and(|b| keep(&dir, &b).is_ok())).count())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("obsydyn-pics-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }
    fn picture(w: u32, h: u32, format: ImageFormat) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        image::DynamicImage::new_rgb8(w, h).write_to(&mut out, format).unwrap();
        out.into_inner()
    }

    #[test]
    fn a_token_opens_only_its_own_time() {
        let now = Instant::now();
        let t = open_session(tmp("t"), now);
        assert!(check(&session(), &t, now).is_ok());
        assert_eq!(check(&session(), "wrong", now), Err(Refused::Token));
        assert_eq!(check(&session(), "", now), Err(Refused::Token));
        assert_eq!(check(&session(), &t, now + TOKEN_LIFE), Err(Refused::Token));
        // a new screen makes the old code useless, and so does closing it
        let second = open_session(tmp("t"), now);
        assert_eq!(check(&session(), &t, now), Err(Refused::Token));
        pics_close();
        assert_eq!(check(&session(), &second, now), Err(Refused::Token));
    }

    #[test]
    fn uploads_are_rate_limited() {
        let now = Instant::now();
        let mut s = Session { token: "a".into(), dir: tmp("r"), until: now + TOKEN_LIFE, added: 0, burst: 40.0, at: now };
        assert!((0..40).all(|_| take(&mut s, now)));
        assert!(!take(&mut s, now));
        assert!(take(&mut s, now + Duration::from_secs(1)));
    }

    #[test]
    fn only_real_pictures_of_a_sane_size_are_kept() {
        let d = tmp("k");
        assert_eq!(keep(&d, b"<html>not a picture</html>"), Err(Refused::Type));
        assert_eq!(keep(&d, b"GIF89a\x01\x00\x01\x00\x00\x00\x00;"), Err(Refused::Type));
        assert_eq!(keep(&d, &vec![0u8; MAX_BYTES + 1]), Err(Refused::TooBig));
        // a bomb: a tiny file whose header claims 30000 x 30000
        let mut bomb = picture(1, 1, ImageFormat::Png);
        bomb[16..20].copy_from_slice(&30000u32.to_be_bytes());
        bomb[20..24].copy_from_slice(&30000u32.to_be_bytes());
        let crc = crc(&bomb[12..29]);
        bomb[29..33].copy_from_slice(&crc.to_be_bytes());
        assert!(matches!(keep(&d, &bomb), Err(Refused::TooBig | Refused::Broken)));
        for f in [ImageFormat::Png, ImageFormat::Jpeg] { assert!(valid_name(&keep(&d, &picture(8, 6, f)).unwrap())) }
        let big = keep(&d, &picture(4200, 100, ImageFormat::Png)).unwrap();
        assert_eq!(image::image_dimensions(d.join(big)).unwrap().0, MAX_SIDE);
        let _ = std::fs::remove_dir_all(d);
    }

    fn crc(b: &[u8]) -> u32 {
        !b.iter().fold(!0u32, |mut c, &x| { c ^= u32::from(x); for _ in 0..8 { c = if c & 1 == 1 { (c >> 1) ^ 0xedb8_8320 } else { c >> 1 } } c })
    }

    #[test]
    fn location_data_does_not_survive() {
        let d = tmp("x");
        let mut jpeg = picture(8, 8, ImageFormat::Jpeg);
        let note = b"Exif\0\0GPS 52.5200N 13.4050E";
        let mut seg = vec![0xff, 0xe1];
        seg.extend_from_slice(&((note.len() as u16 + 2).to_be_bytes()));
        seg.extend_from_slice(note);
        jpeg.splice(2..2, seg);
        let name = keep(&d, &jpeg).unwrap();
        for file in [name.clone(), format!("{name}.small")] {
            let kept = std::fs::read(d.join(file)).unwrap();
            assert!(!kept.windows(4).any(|w| w == b"Exif") && !kept.windows(7).any(|w| w == b"52.5200"));
        }
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn names_from_outside_are_never_paths_and_the_folder_has_a_limit() {
        for bad in ["../secret.jpg", "..\\..\\a.jpg", "C:\\x.jpg", "0123456789abcde/.jpg", "0123456789abcdef.png", "", "0123456789abcdeg.jpg"] { assert!(!valid_name(bad), "{bad}") }
        let d = tmp("n");
        std::fs::create_dir_all(&d).unwrap();
        for i in 0..MAX_PICTURES { std::fs::write(d.join(format!("{i:016x}.jpg")), b"x").unwrap() }
        assert_eq!(keep(&d, &picture(2, 2, ImageFormat::Png)), Err(Refused::TooMany));
        let _ = std::fs::remove_dir_all(d);
    }
}

#[cfg(test)]
mod shipped {
    /// No shipped picture may show a seam: a straight line where bare black (padding) meets picture. The
    /// screensaver pans over them, so every line inside the file can come into view.
    #[test]
    fn no_shipped_picture_has_a_cut_edge() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../public/saver");
        let mut bad = Vec::new();
        for f in std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()) {
            let name = f.file_name().unwrap().to_string_lossy().to_string();
            if !name.ends_with(".webp") || name.ends_with("-front.webp") { continue }
            let img = image::open(&f).unwrap().to_rgb8();
            let (w, h) = img.dimensions();
            let light = |x: u32, y: u32| img.get_pixel(x, y).0.iter().copied().max().unwrap();
            for (lines, len, across) in [(w, h, true), (h, w, false)] {
                let at = |line: u32, i: u32| if across { light(line, i) } else { light(i, line) };
                // lines a few pixels apart (the codec softens a step); more than a seventh lit, which the tangent of a
                // planet's round limb never is
                for line in 4..lines - 4 {
                    let (a, b): (Vec<u8>, Vec<u8>) = (0..len).map(|i| (at(line - 3, i), at(line + 3, i))).unzip();
                    for (bare, other) in [(&a, &b), (&b, &a)] {
                        let lit = other.iter().filter(|&&v| v > 24).count() as u32 > len / 7;
                        // and padding beside a faintly lifted black (a box around a dim glow)
                        let boxed = bare.iter().all(|&v| v <= 1) && other.iter().filter(|&&v| v >= 3).count() as u32 > len * 2 / 3;
                        if bare.iter().all(|&v| v <= 6) && lit || boxed {
                            bad.push(format!("{name} {} {line}", if across { "column" } else { "row" }));
                        }
                    }
                }
            }
        }
        bad.dedup_by_key(|s| s.rsplit_once(' ').map(|x| x.0.to_string()));
        assert!(bad.is_empty(), "{bad:?}");
    }
}

#[cfg(test)]
mod phone_page {
    /// For trying the phone page in a browser against this very code, on this PC only (127.0.0.1):
    /// `cargo test serve_the_phone_page -- --ignored --nocapture`, with OBSYDYN_PICS_TEST set to an empty folder.
    /// The code is good for OBSYDYN_PICS_SECONDS; it ends when a file "stop" appears in the folder.
    #[test]
    #[ignore]
    fn serve_the_phone_page() {
        let Ok(dir) = std::env::var("OBSYDYN_PICS_TEST").map(std::path::PathBuf::from) else { return };
        let life: u64 = std::env::var("OBSYDYN_PICS_SECONDS").ok().and_then(|s| s.parse().ok()).unwrap_or(600);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let token = super::open_session(dir.join("kept"), std::time::Instant::now() - (super::TOKEN_LIFE - std::time::Duration::from_secs(life)));
        std::fs::write(dir.join("url"), format!("http://{}/pics?t={token}", listener.local_addr().unwrap())).unwrap();
        let end = std::time::Instant::now() + std::time::Duration::from_secs(300);
        while !dir.join("stop").exists() && std::time::Instant::now() < end {
            match listener.accept() {
                Ok((mut s, _)) => { s.set_nonblocking(false).unwrap(); std::thread::spawn(move || super::serve(&mut s)); }
                Err(_) => std::thread::sleep(std::time::Duration::from_millis(30)),
            }
        }
    }
}
