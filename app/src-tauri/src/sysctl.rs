//! Real Sound and Display settings: system volume, audio output, screen resolution and refresh rate.
//! Windows: Core Audio and the display settings API. Linux: wpctl (PipeWire) and kscreen-doctor (KDE).
//! Under gamescope the display is fixed by gamescope itself, so no modes are offered there.

use serde::Serialize;

#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Mode { pub w: u32, pub h: u32, pub hz: u32 }

#[derive(Serialize, Default)]
pub struct Display { pub current: Option<Mode>, pub modes: Vec<Mode>, pub output: String }

#[derive(Serialize, Default)]
pub struct Audio {
    /// 0..1, None when it cannot be read
    pub volume: Option<f32>,
    pub muted: bool,
    /// (id, name, is default): the playback devices that are there now.
    pub outputs: Vec<(String, String, bool)>,
}

fn sorted(mut v: Vec<Mode>) -> Vec<Mode> {
    v.sort_by(|a, b| (b.w * b.h, b.hz).cmp(&(a.w * a.h, a.hz)));
    v.dedup();
    v
}

// ------------------------------------------------------------ Windows

#[cfg(windows)]
mod imp {
    use super::*;
    use windows_sys::Win32::Graphics::Gdi::{ChangeDisplaySettingsW, EnumDisplaySettingsW, CDS_UPDATEREGISTRY, DEVMODEW, DISP_CHANGE_SUCCESSFUL, DM_DISPLAYFREQUENCY, DM_PELSHEIGHT, DM_PELSWIDTH, ENUM_CURRENT_SETTINGS};

    fn devmode() -> DEVMODEW {
        let mut dm: DEVMODEW = unsafe { std::mem::zeroed() };
        dm.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        dm
    }

    pub fn display() -> Display {
        let mut d = Display { output: "Main screen".into(), ..Default::default() };
        let mut dm = devmode();
        if unsafe { EnumDisplaySettingsW(std::ptr::null(), ENUM_CURRENT_SETTINGS, &mut dm) } != 0 {
            d.current = Some(Mode { w: dm.dmPelsWidth, h: dm.dmPelsHeight, hz: dm.dmDisplayFrequency });
        }
        let bpp = dm.dmBitsPerPel;
        let mut i = 0;
        let mut v = Vec::new();
        loop {
            let mut m = devmode();
            if unsafe { EnumDisplaySettingsW(std::ptr::null(), i, &mut m) } == 0 { break }
            if m.dmBitsPerPel == bpp && m.dmPelsWidth >= 1024 && m.dmDisplayFrequency > 1 {
                v.push(Mode { w: m.dmPelsWidth, h: m.dmPelsHeight, hz: m.dmDisplayFrequency });
            }
            i += 1;
        }
        d.modes = sorted(v);
        d
    }

    /// keep = false: only until the next restart (used while the 15 second check runs)
    pub fn set_mode(m: &Mode, keep: bool) -> Result<(), String> {
        let mut dm = devmode();
        dm.dmPelsWidth = m.w;
        dm.dmPelsHeight = m.h;
        dm.dmDisplayFrequency = m.hz;
        dm.dmFields = DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY;
        let r = unsafe { ChangeDisplaySettingsW(&dm, if keep { CDS_UPDATEREGISTRY } else { 0 }) };
        if r == DISP_CHANGE_SUCCESSFUL { Ok(()) } else { Err(format!("the screen refused this mode ({r})")) }
    }

    fn endpoint() -> windows::core::Result<windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume> {
        use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eConsole)?;
            dev.Activate(CLSCTX_ALL, None)
        }
    }

    pub fn audio() -> Audio {
        let mut a = Audio::default();
        if let Ok(ep) = endpoint() {
            unsafe {
                a.volume = ep.GetMasterVolumeLevelScalar().ok();
                a.muted = ep.GetMute().map(|b| b.as_bool()).unwrap_or(false);
            }
        }
        a.outputs = outputs().unwrap_or_default();
        a
    }

    /// The active playback devices: (id, name, is the default).
    fn outputs() -> windows::core::Result<Vec<(String, String, bool)>> {
        use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
        use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED, STGM_READ};
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let id_of = |d: &windows::Win32::Media::Audio::IMMDevice| -> windows::core::Result<String> {
                let p = d.GetId()?;
                let s = p.to_string().unwrap_or_default();
                CoTaskMemFree(Some(p.0 as _));
                Ok(s)
            };
            let default = en.GetDefaultAudioEndpoint(eRender, eConsole).and_then(|d| id_of(&d)).unwrap_or_default();
            let all = en.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            let mut v = Vec::new();
            for i in 0..all.GetCount()? {
                let d = all.Item(i)?;
                let id = id_of(&d)?;
                let name = d.OpenPropertyStore(STGM_READ).and_then(|s| s.GetValue(&PKEY_Device_FriendlyName)).map(|v| v.to_string()).unwrap_or_default();
                let is = id == default;
                v.push((id.clone(), if name.is_empty() { id } else { name }, is));
            }
            Ok(v)
        }
    }


    fn endpoint_of(id: &str) -> windows::core::Result<windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume> {
        use windows::core::PCWSTR;
        use windows::Win32::Media::Audio::{IMMDeviceEnumerator, MMDeviceEnumerator};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
        let wide: Vec<u16> = id.encode_utf16().chain([0]).collect();
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            en.GetDevice(PCWSTR(wide.as_ptr()))?.Activate(CLSCTX_ALL, None)
        }
    }

    /// (volume 0..1, muted) of one device; None when it is gone.
    pub fn volume_of(id: &str) -> Option<(f32, bool)> {
        let ep = endpoint_of(id).ok()?;
        unsafe { Some((ep.GetMasterVolumeLevelScalar().ok()?, ep.GetMute().ok()?.as_bool())) }
    }

    pub fn set_volume_of(id: &str, v: f32, mute: bool) -> Result<(), String> {
        let ep = endpoint_of(id).map_err(|e| e.to_string())?;
        unsafe {
            ep.SetMasterVolumeLevelScalar(v.clamp(0.0, 1.0), std::ptr::null()).map_err(|e| e.to_string())?;
            ep.SetMute(mute, std::ptr::null()).map_err(|e| e.to_string())
        }
    }

    pub fn set_volume(v: f32) -> Result<(), String> {
        let ep = endpoint().map_err(|e| e.to_string())?;
        unsafe {
            ep.SetMasterVolumeLevelScalar(v.clamp(0.0, 1.0), std::ptr::null()).map_err(|e| e.to_string())?;
            if v > 0.0 { let _ = ep.SetMute(false, std::ptr::null()); }
        }
        Ok(())
    }

    /// Makes this device the default for games and media (the call device stays). Windows has no documented
    /// function for it: this is the policy interface its own sound settings and the usual switchers use.
    pub fn set_output(id: &str) -> Result<(), String> {
        use windows::core::{GUID, HRESULT, IUnknown, Interface, PCWSTR};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
        const CLIENT: GUID = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
        const POLICY: GUID = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);
        // only a device that is there now
        if !outputs().map_err(|e| e.to_string())?.iter().any(|o| o.0 == id) { return Err("That sound device is not connected".into()) }
        let wide: Vec<u16> = id.encode_utf16().chain([0]).collect();
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let unknown: IUnknown = CoCreateInstance(&CLIENT, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            let mut raw = std::ptr::null_mut();
            unknown.query(&POLICY, &mut raw).ok().map_err(|e| e.to_string())?;
            let policy = IUnknown::from_raw(raw); // released when it goes out of scope
            // slot 13 of the interface: SetDefaultEndpoint(id, role)
            let table = *(policy.as_raw() as *const *const usize);
            let set: unsafe extern "system" fn(*mut core::ffi::c_void, PCWSTR, u32) -> HRESULT = std::mem::transmute(*table.add(13));
            for role in [0u32, 1] { set(policy.as_raw(), PCWSTR(wide.as_ptr()), role).ok().map_err(|e| e.to_string())?; }
        }
        Ok(())
    }
}

// ------------------------------------------------------------ Linux

#[cfg(not(windows))]
mod imp {
    use super::*;

    fn out(cmd: &str, args: &[&str]) -> Option<String> {
        let o = obsydyn_core::host::command(cmd).args(args).output().ok()?;
        o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
    }

    fn gamescope() -> bool {
        std::env::var("GAMESCOPE_WAYLAND_DISPLAY").is_ok() || std::env::var("XDG_CURRENT_DESKTOP").map(|d| d.contains("gamescope")).unwrap_or(false)
    }

    /// kscreen-doctor -j: outputs[].{name, enabled, currentModeId, modes[].{id, size{width,height}, refreshRate}}
    pub fn display() -> Display {
        let mut d = Display::default();
        if gamescope() { d.output = "gamescope".into(); return d }
        let Some(j) = out("kscreen-doctor", &["-j"]) else { return d };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&j) else { return d };
        let Some(o) = v["outputs"].as_array().and_then(|a| a.iter().find(|o| o["enabled"].as_bool() == Some(true))) else { return d };
        d.output = o["name"].as_str().unwrap_or_default().to_string();
        let cur = o["currentModeId"].as_str().map(String::from).or_else(|| o["currentModeId"].as_u64().map(|n| n.to_string()));
        let mut v = Vec::new();
        for m in o["modes"].as_array().into_iter().flatten() {
            let mode = Mode { w: m["size"]["width"].as_u64().unwrap_or(0) as u32, h: m["size"]["height"].as_u64().unwrap_or(0) as u32, hz: m["refreshRate"].as_f64().unwrap_or(0.0).round() as u32 };
            if mode.w < 1024 { continue }
            let id = m["id"].as_str().map(String::from).or_else(|| m["id"].as_u64().map(|n| n.to_string()));
            if id.is_some() && id == cur { d.current = Some(mode.clone()) }
            v.push(mode);
        }
        d.modes = sorted(v);
        d
    }

    pub fn set_mode(m: &Mode, _keep: bool) -> Result<(), String> {
        let d = display();
        if d.output.is_empty() || d.output == "gamescope" { return Err("The screen mode is set by gamescope here".into()) }
        let arg = format!("output.{}.mode.{}x{}@{}", d.output, m.w, m.h, m.hz);
        out("kscreen-doctor", &[&arg]).map(|_| ()).ok_or_else(|| "kscreen-doctor refused this mode".into())
    }

    pub fn audio() -> Audio {
        let mut a = Audio::default();
        if let Some(s) = out("wpctl", &["get-volume", "@DEFAULT_AUDIO_SINK@"]) {
            a.volume = s.split_whitespace().nth(1).and_then(|v| v.parse().ok());
            a.muted = s.contains("MUTED");
        }
        // wpctl status: the Sinks block under Audio, lines like " │  *   47. Speakers [vol: 0.40]"
        if let Some(s) = out("wpctl", &["status"]) {
            let mut in_audio = false;
            let mut in_sinks = false;
            for line in s.lines() {
                let t = line.trim_start_matches(|c: char| c == ' ' || c == '│' || c == '├' || c == '└' || c == '─').trim();
                if line.starts_with("Audio") { in_audio = true; continue }
                if line.starts_with("Video") || line.starts_with("Settings") { in_audio = false }
                if !in_audio { continue }
                if t.starts_with("Sinks:") { in_sinks = true; continue }
                if t.ends_with(':') { in_sinks = false; continue }
                if !in_sinks || t.is_empty() { continue }
                let def = t.starts_with('*');
                let t = t.trim_start_matches('*').trim();
                if let Some((id, rest)) = t.split_once(". ") {
                    let name = rest.split(" [vol:").next().unwrap_or(rest).trim().to_string();
                    if id.chars().all(|c| c.is_ascii_digit()) { a.outputs.push((id.to_string(), name, def)) }
                }
            }
        }
        a
    }

    pub fn set_volume(v: f32) -> Result<(), String> {
        let v = format!("{:.2}", v.clamp(0.0, 1.0));
        out("wpctl", &["set-volume", "@DEFAULT_AUDIO_SINK@", &v]).ok_or("wpctl failed")?;
        let _ = out("wpctl", &["set-mute", "@DEFAULT_AUDIO_SINK@", "0"]);
        Ok(())
    }

    /// wpctl get-volume: "Volume: 0.40" or "Volume: 0.40 [MUTED]"
    pub fn volume_of(id: &str) -> Option<(f32, bool)> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) { return None }
        let s = out("wpctl", &["get-volume", id])?;
        Some((s.split_whitespace().nth(1)?.parse().ok()?, s.contains("MUTED")))
    }
    pub fn set_volume_of(id: &str, v: f32, mute: bool) -> Result<(), String> {
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) { return Err("bad id".into()) }
        out("wpctl", &["set-volume", id, &format!("{:.2}", v.clamp(0.0, 1.0))]).ok_or("wpctl failed")?;
        out("wpctl", &["set-mute", id, if mute { "1" } else { "0" }]).map(|_| ()).ok_or_else(|| "wpctl failed".into())
    }
    pub fn set_output(id: &str) -> Result<(), String> {
        if !id.chars().all(|c| c.is_ascii_digit()) { return Err("bad id".into()) }
        out("wpctl", &["set-default", id]).map(|_| ()).ok_or_else(|| "wpctl failed".into())
    }
}

pub use imp::{audio, display, set_mode, set_output, set_volume, set_volume_of, volume_of};

// ------------------------------------------------------------ streaming helper

/// Is Sunshine (the streaming server) installed? Only looked for, never installed or configured here.
#[tauri::command(async)]
pub fn sunshine_found() -> bool {
    #[cfg(windows)]
    { ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(std::env::var_os).any(|p| std::path::Path::new(&p).join("Sunshine").join("sunshine.exe").is_file()) }
    #[cfg(not(windows))]
    { ["/usr/bin/sunshine", "/usr/local/bin/sunshine", "/var/lib/flatpak/app/dev.lizardbyte.app.Sunshine"].iter().any(|p| std::path::Path::new(p).exists()) }
}
