//! "Moment cards": when a trophy unlocks during a game, a picture of the game at that moment.
//!
//! Windows: Windows.Graphics.Capture of the window that is in front (promptcap.rs), so only the game
//! is in the picture, not Obsydyn's own pop-up. Linux: the screenshot tool that is installed
//! (Spectacle, grim, gnome-screenshot); the xdg portal is not used, it would ask every time.
//! Pictures are kept in Pictures/Obsydyn/Trophy moments, at most 960 pixels wide, apart from the
//! gallery of screenshots.

use base64::Engine;
use std::path::{Path, PathBuf};

#[allow(dead_code)]
pub fn folder() -> PathBuf { crate::shots::folder().join("Trophy moments") }

/// (width, height, RGBA) of the game that is in front right now.
#[cfg(windows)]
fn grab_game() -> Result<(u32, u32, Vec<u8>), String> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, IsIconic};
    let fg = unsafe { GetForegroundWindow() } as isize;
    if fg == 0 { return Err("no window in front".into()) }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(fg as *mut _, &mut pid) };
    if pid == std::process::id() { return Err("Obsydyn is in front, not the game".into()) }
    if unsafe { IsIconic(fg as *mut _) } != 0 { return Err("the game is minimised".into()) }
    let mut g = crate::promptcap::Grabber::new(fg)?;
    for _ in 0..25 {
        if let Some(img) = g.grab()? {
            let rgba: Vec<u8> = img.px.chunks(3).flat_map(|c| [c[0], c[1], c[2], 255]).collect();
            return Ok((img.w as u32, img.h as u32, rgba));
        }
        std::thread::sleep(std::time::Duration::from_millis(80));
    }
    Err("the game window gave no picture".into())
}

#[cfg(not(windows))]
fn grab_game() -> Result<(u32, u32, Vec<u8>), String> {
    let tmp = crate::shots::exchange_file("obsydyn-moment.png");
    let _ = std::fs::remove_file(&tmp);
    let t = tmp.to_string_lossy().to_string();
    let tries: [(&str, Vec<&str>); 3] = [("spectacle", vec!["-b", "-n", "-f", "-o", &t]), ("grim", vec![&t]), ("gnome-screenshot", vec!["-f", &t])];
    // Flatpak's helper on the host does not always have the screen
    let env = obsydyn_core::host::screen_env();
    for (prog, args) in tries {
        if obsydyn_core::host::command_in(prog, &args, None, &env).status().map(|s| s.success()).unwrap_or(false) && tmp.is_file() { break }
    }
    let file = std::fs::File::open(&tmp).map_err(|_| "No screenshot tool found (Spectacle or grim)".to_string())?;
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
    Ok((info.width, info.height, rgba))
}

/// Saves the picture of the game for this trophy and returns the file.
pub fn capture(game: &str, trophy: &str) -> Result<PathBuf, String> {
    let (w, h, rgba) = grab_game()?;
    let (tw, th, small) = if w > 960 { crate::shots::shrink(w, h, &rgba, 960) } else { (w, h, rgba) };
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let name = format!("{} {} {}.png", crate::shots::safe(game), crate::shots::safe(trophy), ms);
    crate::shots::write_capture(Some("Trophy moments"), &name, &crate::shots::encode(tw, th, &small).ok_or("could not encode the image")?, None).map(|x| x.0)
}

/// A moment picture as a data URL. Only files in the moments folder.
pub fn image(path: &str) -> Result<String, String> {
    let p = PathBuf::from(path);
    if !crate::shots::folders().iter().any(|f| inside(&p, &f.join("Trophy moments"))) { return Err("not a trophy moment".into()) }
    let b = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))
}

/// Whether `p` is a file inside `dir`, after resolving `..` and links.
pub fn inside(p: &Path, dir: &Path) -> bool {
    match (p.canonicalize(), dir.canonicalize()) { (Ok(p), Ok(d)) => p.starts_with(d) && p.is_file(), _ => false }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_files_inside_the_folder_count() {
        let d = std::env::temp_dir().join("obsydyn-moments-test");
        let _ = std::fs::create_dir_all(&d);
        let f = d.join("a.png");
        std::fs::write(&f, b"x").unwrap();
        assert!(inside(&f, &d));
        assert!(!inside(&d.join("..").join("nothing.png"), &d));
        assert!(!inside(&d, &d));
    }
}
