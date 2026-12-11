//! A program's own icon, for games and apps without cover art: on Windows the 256 px image Explorer
//! shows (shell image factory), as a PNG data URL the UI can show and cache.

use base64::Engine;
use std::path::{Path, PathBuf};

/// The program a game folder most likely starts: the largest .exe near the top that isn't a helper.
pub fn main_exe(dir: &Path) -> Option<PathBuf> {
    const SKIP: [&str; 10] = ["unins", "crash", "redist", "setup", "launcher", "helper", "update", "vc_", "dxsetup", "easyanticheat"];
    let mut best: Option<(u64, PathBuf)> = None;
    let mut stack = vec![(dir.to_path_buf(), 0)];
    while let Some((d, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                if depth < 3 { stack.push((p, depth + 1)) }
                continue;
            }
            let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            if !name.ends_with(".exe") || SKIP.iter().any(|s| name.contains(s)) { continue }
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            if best.as_ref().map_or(true, |(b, _)| size > *b) { best = Some((size, p)) }
        }
    }
    best.map(|(_, p)| p)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn data_url(width: u32, height: u32, rgba: &[u8]) -> Option<String> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, width, height);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().ok()?;
        w.write_image_data(rgba).ok()?;
    }
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(out)))
}

#[cfg(windows)]
pub fn exe_icon(path: &Path) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, GetObjectW, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ};
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY};
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let f: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None).ok()?;
        let hbm = f.GetImage(SIZE { cx: 256, cy: 256 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
        let mut bm = BITMAP::default();
        GetObjectW(HGDIOBJ(hbm.0), std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut _));
        let (w, h) = (bm.bmWidth.max(0) as u32, bm.bmHeight.max(0) as u32);
        let mut px = vec![0u8; (w * h * 4) as usize];
        let mut bi = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w as i32, biHeight: -(h as i32), biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() }, ..Default::default() };
        let dc = CreateCompatibleDC(None);
        let lines = GetDIBits(dc, hbm, 0, h, Some(px.as_mut_ptr() as *mut _), &mut bi, DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        let _ = DeleteObject(HGDIOBJ(hbm.0));
        if lines == 0 || w == 0 { return None }
        // BGRA to RGBA; icons without alpha come back fully transparent, then everything is opaque
        let any_alpha = px.chunks(4).any(|c| c[3] != 0);
        for c in px.chunks_mut(4) {
            c.swap(0, 2);
            if !any_alpha { c[3] = 255 }
        }
        data_url(w, h, &px)
    }
}

#[cfg(not(windows))]
pub fn exe_icon(_path: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_main_program_is_the_largest_exe_that_is_not_a_helper() {
        let t = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(t.path().join("bin")).unwrap();
        std::fs::write(t.path().join("unins000.exe"), vec![0u8; 9000]).unwrap();
        std::fs::write(t.path().join("bin/Game.exe"), vec![0u8; 5000]).unwrap();
        std::fs::write(t.path().join("Small.exe"), vec![0u8; 10]).unwrap();
        assert!(main_exe(t.path()).unwrap().ends_with("Game.exe"));
    }

    #[cfg(windows)]
    #[test]
    fn a_windows_program_gives_a_png_icon() {
        let exe = PathBuf::from(std::env::var("SystemRoot").unwrap()).join("notepad.exe");
        let url = exe_icon(&exe).expect("notepad has an icon");
        assert!(url.starts_with("data:image/png;base64,") && url.len() > 1000);
    }
}
