//! The Pictures folder, browsed with a controller to choose an own background. Read only; names are
//! checked so nothing outside the folder can be asked for.

use base64::Engine;
use serde::Serialize;
use std::path::{Component, Path, PathBuf};

#[derive(Serialize, Default)]
pub struct Listing { pub folders: Vec<String>, pub pictures: Vec<String> }

/// `rel` below `root`, only through plain names, and not through a link that leaves it.
fn inside(root: &Path, rel: &str) -> Option<PathBuf> {
    let r = Path::new(rel);
    if !r.components().all(|c| matches!(c, Component::Normal(_))) { return None }
    let full = root.join(r).canonicalize().ok()?;
    full.starts_with(root.canonicalize().ok()?).then_some(full)
}

fn is_picture(n: &str) -> bool { let n = n.to_ascii_lowercase(); n.ends_with(".png") || n.ends_with(".jpg") || n.ends_with(".jpeg") }

fn list(root: &Path, rel: &str) -> Result<Listing, String> {
    let dir = inside(root, rel).ok_or("That folder cannot be opened")?;
    let mut out = Listing::default();
    for e in std::fs::read_dir(dir).map_err(|_| "That folder cannot be opened")?.flatten().take(4000) {
        let n = e.file_name().to_string_lossy().to_string();
        if n.starts_with('.') { continue }
        match e.file_type() {
            Ok(t) if t.is_dir() => out.folders.push(n),
            Ok(t) if t.is_file() && is_picture(&n) => out.pictures.push(n),
            _ => {}
        }
    }
    out.folders.sort_by_key(|n| n.to_lowercase());
    out.pictures.sort_by_key(|n| n.to_lowercase());
    Ok(out)
}

/// The picture as a JPEG data address, no wider than `max` pixels.
fn jpeg(root: &Path, rel: &str, max: u32) -> Result<String, String> {
    let p = inside(root, rel).filter(|p| p.file_name().is_some_and(|n| is_picture(&n.to_string_lossy()))).ok_or("That picture cannot be opened")?;
    if std::fs::metadata(&p).map_err(|_| "That picture cannot be opened")?.len() > 60_000_000 { return Err("That picture is too large".into()) }
    let bytes = std::fs::read(&p).map_err(|_| "That picture cannot be opened")?;
    let img = image::load_from_memory(&bytes).map_err(|_| "That picture cannot be opened")?;
    let img = if img.width() > max { img.thumbnail(max, max * 2) } else { img };
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 84).encode_image(&img.to_rgb8()).map_err(|e| e.to_string())?;
    Ok(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(out)))
}

#[tauri::command]
pub async fn pictures_list(rel: String) -> Result<Listing, String> {
    tauri::async_runtime::spawn_blocking(move || list(&crate::shots::pictures_dir(), &rel)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn pictures_image(rel: String, small: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || jpeg(&crate::shots::pictures_dir(), &rel, if small { 360 } else { 2560 })).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pictures_inside_the_folder() {
        let d = std::env::temp_dir().join(format!("obsydyn-pictures-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let root = d.join("Pictures");
        std::fs::create_dir_all(root.join("Trip")).unwrap();
        image::RgbImage::new(800, 400).save(root.join("Trip").join("a.png")).unwrap();
        std::fs::write(root.join("notes.txt"), b"x").unwrap();
        image::RgbImage::new(8, 8).save(d.join("outside.png")).unwrap();

        let top = list(&root, "").unwrap();
        assert_eq!((top.folders, top.pictures), (vec!["Trip".to_string()], Vec::<String>::new()));
        assert_eq!(list(&root, "Trip").unwrap().pictures, ["a.png"]);
        assert!(jpeg(&root, "Trip/a.png", 360).unwrap().starts_with("data:image/jpeg;base64,"));
        for bad in ["../outside.png", "Trip/../../outside.png", "notes.txt"] { assert!(jpeg(&root, bad, 360).is_err(), "{bad}") }
        assert!(list(&root, "..").is_err());
        std::fs::remove_dir_all(d).unwrap();
    }
}
