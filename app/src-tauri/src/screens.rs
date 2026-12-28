//! Which screen is connected: its EDID (maker, model, serial, name), else its name and resolution. Read only.
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Screen { pub key: String, pub name: String, pub w: u32, pub h: u32 }

#[derive(Debug, PartialEq)]
pub struct Edid { pub maker: String, pub product: u16, pub serial: u32, pub name: String }

/// The first 128 bytes of an EDID block.
pub fn parse_edid(e: &[u8]) -> Option<Edid> {
    if e.len() < 128 || e[..8] != [0, 255, 255, 255, 255, 255, 255, 0] { return None }
    // three letters, five bits each
    let m = u16::from_be_bytes([e[8], e[9]]);
    let maker: String = [10, 5, 0].iter().map(|s| (b'A' - 1 + ((m >> s) & 31) as u8) as char).collect();
    // a text descriptor of type 0xFC holds the model name
    let name = e[54..126].chunks_exact(18).find(|d| d[..4] == [0, 0, 0, 0xFC])
        .map(|d| d[5..18].iter().take_while(|&&c| c != b'\n').filter(|c| c.is_ascii_graphic() || **c == b' ').map(|&c| c as char).collect::<String>().trim().to_string())
        .unwrap_or_default();
    Some(Edid { maker, product: u16::from_le_bytes([e[10], e[11]]), serial: u32::from_le_bytes([e[12], e[13], e[14], e[15]]), name })
}

/// With an EDID the screen is the same one at any resolution; without it, name and resolution have to do.
pub fn describe(edid: Option<Edid>, fallback: &str, w: u32, h: u32) -> Screen {
    match edid {
        Some(e) => {
            let name = if e.name.is_empty() { format!("{} {:04X}", e.maker, e.product) } else { e.name };
            Screen { key: format!("edid:{}-{:04X}-{:08X}-{name}", e.maker, e.product, e.serial), name, w, h }
        }
        None => Screen { key: format!("name:{fallback}:{w}x{h}"), name: fallback.to_string(), w, h },
    }
}

#[cfg(windows)]
fn read() -> Option<Screen> {
    use windows_sys::Win32::Graphics::Gdi::{EnumDisplayDevicesW, EnumDisplaySettingsW, DEVMODEW, DISPLAY_DEVICEW, ENUM_CURRENT_SETTINGS};
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_BINARY};
    const PRIMARY: u32 = 4;
    const INTERFACE_NAME: u32 = 1;
    let text = |b: &[u16]| String::from_utf16_lossy(&b[..b.iter().position(|&c| c == 0).unwrap_or(b.len())]);
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    for i in 0..16 {
        let mut a: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        a.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        if unsafe { EnumDisplayDevicesW(std::ptr::null(), i, &mut a, 0) } == 0 { break }
        if a.StateFlags & PRIMARY == 0 { continue }
        let mut dm: DEVMODEW = unsafe { std::mem::zeroed() };
        dm.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        if unsafe { EnumDisplaySettingsW(a.DeviceName.as_ptr(), ENUM_CURRENT_SETTINGS, &mut dm) } == 0 { return None }
        let mut m: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        m.cb = a.cb;
        if unsafe { EnumDisplayDevicesW(a.DeviceName.as_ptr(), 0, &mut m, INTERFACE_NAME) } == 0 { return None }
        // \\?\DISPLAY#GSM76F9#5&...#{guid}
        let id = text(&m.DeviceID);
        let mut parts = id.split('#').skip(1);
        let edid = parts.next().zip(parts.next()).and_then(|(model, inst)| {
            let key = wide(&format!("SYSTEM\\CurrentControlSet\\Enum\\DISPLAY\\{model}\\{inst}\\Device Parameters"));
            let mut buf = [0u8; 512];
            let mut len = buf.len() as u32;
            let r = unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, key.as_ptr(), wide("EDID").as_ptr(), RRF_RT_REG_BINARY, std::ptr::null_mut(), buf.as_mut_ptr() as _, &mut len) };
            (r == 0).then(|| parse_edid(&buf[..len as usize])).flatten()
        });
        return Some(describe(edid, &text(&m.DeviceString), dm.dmPelsWidth, dm.dmPelsHeight));
    }
    None
}

#[cfg(not(windows))]
fn read() -> Option<Screen> {
    let mut dirs: Vec<_> = std::fs::read_dir("/sys/class/drm").ok()?.flatten().map(|e| e.path()).collect();
    dirs.sort();
    // the first connected output; an outside screen before a built-in panel
    dirs.sort_by_key(|p| p.to_string_lossy().contains("eDP"));
    let dir = dirs.into_iter().find(|p| std::fs::read_to_string(p.join("status")).is_ok_and(|s| s.trim() == "connected"))?;
    let mode = std::fs::read_to_string(dir.join("modes")).unwrap_or_default();
    let (w, h) = mode.lines().next().and_then(|l| l.split_once('x')).map(|(w, h)| (w.parse().unwrap_or(0), h.trim_end_matches('i').parse().unwrap_or(0))).unwrap_or((0, 0));
    let edid = std::fs::read(dir.join("edid")).ok().and_then(|e| parse_edid(&e));
    let conn = dir.file_name()?.to_string_lossy().split_once('-').map(|(_, c)| c.to_string())?;
    Some(describe(edid, &conn, w, h))
}

#[tauri::command(async)]
pub fn screen_now() -> Option<Screen> { read() }

#[cfg(test)]
mod tests {
    use super::*;

    fn block() -> [u8; 128] {
        let mut e = [0u8; 128];
        e[..8].copy_from_slice(&[0, 255, 255, 255, 255, 255, 255, 0]);
        // "GSM": G=7, S=19, M=13
        e[8..10].copy_from_slice(&((7u16 << 10) | (19 << 5) | 13).to_be_bytes());
        e[10..12].copy_from_slice(&0x76F9u16.to_le_bytes());
        e[12..16].copy_from_slice(&5u32.to_le_bytes());
        e[72..90].copy_from_slice(b"\0\0\0\xFC\0LG TV\n       ");
        e
    }

    #[test]
    fn a_screen_is_known_by_its_edid() {
        let e = parse_edid(&block()).unwrap();
        assert_eq!((e.maker.as_str(), e.product, e.serial, e.name.as_str()), ("GSM", 0x76F9, 5, "LG TV"));
        let a = describe(parse_edid(&block()), "x", 3840, 2160);
        let b = describe(parse_edid(&block()), "y", 1920, 1080);
        assert_eq!(a.key, b.key);
        assert_eq!(a.name, "LG TV");
    }

    #[test]
    fn without_an_edid_name_and_resolution_decide() {
        assert!(parse_edid(&[0; 128]).is_none() && parse_edid(&[1, 2]).is_none());
        assert_ne!(describe(None, "TV", 1920, 1080).key, describe(None, "TV", 3840, 2160).key);
    }
}
