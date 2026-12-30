//! The systems' own ways to change one display's colours, and the commands of the calibration screen.
//! Windows: an ICC profile for this user and this display (hardware pipeline, "profile"), or the graphics
//! card's gamma ramp ("ramp"). Linux: KDE's kscreen-doctor, GNOME's colormgr, or xrandr on X11. No
//! administrator rights, no system files.
use crate::calib::{self, Screen, Values};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;

#[derive(Serialize, Clone, Default)]
pub struct Display {
    pub id: String,
    pub name: String,
    pub hdr: bool,
    /// The ways that exist here, the better one first; empty when there is none.
    pub methods: Vec<&'static str>,
    pub saturation: bool,
    /// Something else (f.lux, a maker's tool) already changes the colours.
    pub foreign: bool,
}

/// Colour-manager output → (object path, connector, first profile) per screen.
pub fn colord_devices(text: &str) -> Vec<(String, String, Option<String>)> {
    text.split("\n\n").filter_map(|block| {
        let field = |k: &str| block.lines().find_map(|l| l.trim().strip_prefix(k).map(|v| v.trim().to_string()));
        let path = field("Object Path:")?;
        let connector = block.lines().find_map(|l| l.split_once("XRANDR_name=").map(|x| x.1.trim().to_string())).unwrap_or_default();
        let profile = block.lines().find_map(|l| l.trim().strip_prefix("Profile 1:").map(|v| v.trim().to_string()));
        Some((path, connector, profile))
    }).collect()
}

/// `kscreen-doctor -j` → (profile path, profile source) of one output.
pub fn kde_state(text: &str, output: &str) -> Option<(String, String)> {
    let j: Value = serde_json::from_str(text).ok()?;
    let o = j.get("outputs")?.as_array()?.iter().find(|o| o.get("name").and_then(Value::as_str) == Some(output))?;
    let path = o.get("iccProfilePath").and_then(Value::as_str).unwrap_or("").to_string();
    let source = match o.get("colorProfileSource") {
        Some(Value::String(s)) => s.clone(),
        Some(n) if n.as_i64() == Some(1) => "ICC".into(),
        Some(n) if n.as_i64() == Some(2) => "EDID".into(),
        _ => if path.is_empty() { "sRGB".into() } else { "ICC".into() },
    };
    Some((path, source))
}

/// `xrandr --verbose` → (gamma "r:g:b", brightness) of one output.
pub fn xrandr_state(text: &str, output: &str) -> Option<(String, String)> {
    let mut inside = false;
    let (mut gamma, mut bright) = (None, None);
    for l in text.lines() {
        if !l.starts_with([' ', '\t']) { inside = l.split_whitespace().next() == Some(output) }
        else if inside {
            // xrandr reports the reciprocal of what --gamma was given
            if let Some(v) = l.trim().strip_prefix("Gamma:") {
                let n: Vec<f32> = v.trim().split(':').filter_map(|x| x.parse().ok()).collect();
                if n.len() == 3 && n.iter().all(|x| *x > 0.0) { gamma = Some(format!("{:.3}:{:.3}:{:.3}", 1.0 / n[0], 1.0 / n[1], 1.0 / n[2])) }
            }
            if let Some(v) = l.trim().strip_prefix("Brightness:") { bright = Some(v.trim().to_string()) }
        }
    }
    Some((gamma?, bright?))
}

#[cfg(windows)]
mod os {
    use super::*;
    use std::ffi::c_void;
    use windows_sys::Win32::Devices::Display::*;
    use windows_sys::Win32::Foundation::LUID;
    use windows_sys::Win32::Graphics::Gdi::{CreateDCW, DeleteDC, EnumDisplayDevicesW, DISPLAY_DEVICEW};
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(Some(0)).collect() }
    fn text(w: &[u16]) -> String { String::from_utf16_lossy(&w[..w.iter().position(|&c| c == 0).unwrap_or(w.len())]) }

    /// A function of a system library, looked up when needed: older Windows lacks some of them.
    unsafe fn f<T: Copy>(dll: &str, name: &str) -> Option<T> {
        let m = LoadLibraryW(wide(dll).as_ptr());
        if m.is_null() { return None }
        let n = std::ffi::CString::new(name).ok()?;
        GetProcAddress(m, n.as_ptr().cast()).map(|p| std::mem::transmute_copy(&p))
    }

    struct Target { adapter: LUID, source: u32, gdi: String, id: String, name: String, hdr: bool }

    fn targets() -> Vec<Target> {
        unsafe {
            let (mut paths, mut modes) = (0u32, 0u32);
            if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut paths, &mut modes) != 0 { return Vec::new() }
            let mut p: Vec<DISPLAYCONFIG_PATH_INFO> = vec![std::mem::zeroed(); paths as usize];
            let mut m: Vec<DISPLAYCONFIG_MODE_INFO> = vec![std::mem::zeroed(); modes as usize];
            if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut paths, p.as_mut_ptr(), &mut modes, m.as_mut_ptr(), std::ptr::null_mut()) != 0 { return Vec::new() }
            p.truncate(paths as usize);
            p.iter().filter_map(|p| {
                let mut src: DISPLAYCONFIG_SOURCE_DEVICE_NAME = std::mem::zeroed();
                src.header = DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME, size: std::mem::size_of_val(&src) as u32, adapterId: p.sourceInfo.adapterId, id: p.sourceInfo.id };
                if DisplayConfigGetDeviceInfo(&mut src.header) != 0 { return None }
                let mut tgt: DISPLAYCONFIG_TARGET_DEVICE_NAME = std::mem::zeroed();
                tgt.header = DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME, size: std::mem::size_of_val(&tgt) as u32, adapterId: p.targetInfo.adapterId, id: p.targetInfo.id };
                if DisplayConfigGetDeviceInfo(&mut tgt.header) != 0 { return None }
                let mut col: DISPLAYCONFIG_GET_ADVANCED_COLOR_INFO = std::mem::zeroed();
                col.header = DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: DISPLAYCONFIG_DEVICE_INFO_GET_ADVANCED_COLOR_INFO, size: std::mem::size_of_val(&col) as u32, adapterId: p.targetInfo.adapterId, id: p.targetInfo.id };
                // bit 1: advanced colour is switched on
                let hdr = DisplayConfigGetDeviceInfo(&mut col.header) == 0 && col.Anonymous.value & 2 != 0;
                let name = text(&tgt.monitorFriendlyDeviceName);
                Some(Target { adapter: p.sourceInfo.adapterId, source: p.sourceInfo.id, gdi: text(&src.viewGdiDeviceName), id: text(&tgt.monitorDevicePath), name: if name.is_empty() { "Display".into() } else { name }, hdr })
            }).collect()
        }
    }
    fn target(id: &str) -> Result<Target, String> { targets().into_iter().find(|t| t.id == id).ok_or_else(|| "That display is not connected.".into()) }

    type Ramp = unsafe extern "system" fn(*mut c_void, *mut [u16; 768]) -> i32;
    fn with_dc<T>(gdi: &str, f: impl FnOnce(*mut c_void) -> Option<T>) -> Option<T> {
        unsafe {
            let dc = CreateDCW(wide(gdi).as_ptr(), std::ptr::null(), std::ptr::null(), std::ptr::null());
            if dc.is_null() { return None }
            let out = f(dc as *mut c_void);
            DeleteDC(dc);
            out
        }
    }
    fn get_ramp(gdi: &str) -> Option<Vec<u16>> {
        let get: Ramp = unsafe { f("gdi32.dll", "GetDeviceGammaRamp")? };
        with_dc(gdi, |dc| { let mut r = [0u16; 768]; (unsafe { get(dc, &mut r) } != 0).then(|| r.to_vec()) })
    }
    fn set_ramp(gdi: &str, v: &[u16]) -> Result<(), String> {
        let mut r: [u16; 768] = v.try_into().map_err(|_| "bad ramp".to_string())?;
        let set: Ramp = unsafe { f("gdi32.dll", "SetDeviceGammaRamp").ok_or("no gamma ramp here")? };
        with_dc(gdi, |dc| (unsafe { set(dc, &mut r) } != 0).then_some(())).ok_or_else(|| "Windows refused these colours.".into())
    }

    const USER: i32 = 1; // WCS_PROFILE_MANAGEMENT_SCOPE_CURRENT_USER
    const ICC: i32 = 0; // CPT_ICC
    const WORKING_SPACE: i32 = 5; // CPST_RGB_WORKING_SPACE
    type Add = unsafe extern "system" fn(i32, *const u16, LUID, u32, i32, i32) -> i32;
    type Remove = unsafe extern "system" fn(i32, *const u16, LUID, u32, i32) -> i32;
    type GetDefault = unsafe extern "system" fn(i32, LUID, u32, i32, i32, *mut *mut u16) -> i32;
    type SetDefault = unsafe extern "system" fn(i32, *const u16, i32, i32, LUID, u32) -> i32;
    type UserScope = unsafe extern "system" fn(LUID, u32, *mut i32) -> i32;
    type PerUser = unsafe extern "system" fn(*const u16, u32, i32) -> i32;
    type Install = unsafe extern "system" fn(*const u16, *const u16) -> i32;
    type Uninstall = unsafe extern "system" fn(*const u16, *const u16, i32) -> i32;

    fn pipeline() -> bool { unsafe { f::<Add>("mscms.dll", "ColorProfileAddDisplayAssociation").is_some() } }

    fn default_profile(t: &Target) -> Option<String> {
        unsafe {
            let get: GetDefault = f("mscms.dll", "ColorProfileGetDisplayDefault")?;
            let mut p = std::ptr::null_mut();
            if get(USER, t.adapter, t.source, ICC, WORKING_SPACE, &mut p) < 0 || p.is_null() { return None }
            let n = (0..260).take_while(|&i| *p.add(i) != 0).count();
            let s = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
            if let Some(free) = f::<unsafe extern "system" fn(*mut c_void) -> *mut c_void>("kernel32.dll", "LocalFree") { free(p.cast()); }
            Some(s)
        }
    }
    /// The name Windows' per-user switch wants for this monitor.
    fn device_key(gdi: &str) -> Option<String> {
        unsafe {
            let mut d: DISPLAY_DEVICEW = std::mem::zeroed();
            d.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
            (EnumDisplayDevicesW(wide(gdi).as_ptr(), 0, &mut d, 0) != 0).then(|| text(&d.DeviceKey))
        }
    }
    fn per_user(gdi: &str, on: bool) {
        unsafe {
            // 'mntr'
            if let (Some(set), Some(key)) = (f::<PerUser>("mscms.dll", "WcsSetUsePerUserProfiles"), device_key(gdi)) { set(wide(&key).as_ptr(), 0x6d6e_7472, i32::from(on)); }
        }
    }

    pub fn current(gdi: Option<&str>) -> Option<Display> {
        let all = targets();
        let t = all.iter().find(|t| Some(t.gdi.as_str()) == gdi).or_else(|| all.first())?;
        let identity = Values::default().ramp();
        let foreign = get_ramp(&t.gdi).is_some_and(|r| r.iter().zip(&identity).any(|(a, b)| (i32::from(*a) - i32::from(*b)).abs() > 1500));
        let methods = if t.hdr { vec![] } else if pipeline() { vec!["profile", "ramp"] } else { vec!["ramp"] };
        Some(Display { id: t.id.clone(), name: t.name.clone(), hdr: t.hdr, saturation: methods.first() == Some(&"profile"), methods, foreign })
    }

    pub struct System { pub dir: PathBuf }
    impl Screen for System {
        fn read(&mut self, display: &str, method: &str) -> Result<Value, String> {
            let t = target(display)?;
            if t.hdr { return Err("HDR is on".into()) }
            if method == "ramp" { return get_ramp(&t.gdi).map(|r| json!({ "ramp": r })).ok_or_else(|| "The current colours cannot be read, so nothing is changed.".into()) }
            let mut scope = USER;
            unsafe { if let Some(get) = f::<UserScope>("mscms.dll", "ColorProfileGetDisplayUserScope") { get(t.adapter, t.source, &mut scope); } }
            Ok(json!({ "profile": default_profile(&t), "user": scope == USER }))
        }
        fn apply(&mut self, display: &str, method: &str, _name: &str, profile: &[u8]) -> Result<Value, String> {
            let t = target(display)?;
            if method == "ramp" {
                let r = calib::vcgt(profile).ok_or("This profile has no curves for the gamma ramp.")?;
                set_ramp(&t.gdi, &r)?;
                return Ok(json!({}));
            }
            std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
            let file = format!("Obsydyn-{:x}.icm", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0));
            let path = self.dir.join(&file);
            std::fs::write(&path, profile).map_err(|e| e.to_string())?;
            unsafe {
                let install: Install = f("mscms.dll", "InstallColorProfileW").ok_or("no colour system")?;
                if install(std::ptr::null(), wide(&path.to_string_lossy()).as_ptr()) == 0 { return Err("Windows did not take the colour profile.".into()) }
                per_user(&t.gdi, true);
                let add: Add = f("mscms.dll", "ColorProfileAddDisplayAssociation").ok_or("no colour pipeline")?;
                if add(USER, wide(&file).as_ptr(), t.adapter, t.source, 1, 0) < 0 {
                    let _ = self.restore(display, method, &json!({ "profile": Value::Null, "user": true }), &json!({ "file": file }));
                    return Err("Windows did not take the colour profile for this display.".into());
                }
            }
            Ok(json!({ "file": file }))
        }
        /// No display to take the association from: the installed profile itself is removed (Windows then has
        /// nothing left to use); a gamma ramp is gone with the unplugged screen anyway.
        fn forget(&mut self, _display: &str, method: &str, applied: &Value) -> Result<(), String> {
            let Some(file) = applied["file"].as_str().filter(|_| method != "ramp") else { return Ok(()) };
            unsafe { if let Some(un) = f::<Uninstall>("mscms.dll", "UninstallColorProfileW") { un(std::ptr::null(), wide(file).as_ptr(), 1); } }
            let _ = std::fs::remove_file(self.dir.join(file));
            Ok(())
        }
        fn restore(&mut self, display: &str, method: &str, previous: &Value, applied: &Value) -> Result<(), String> {
            let t = target(display)?;
            if method == "ramp" {
                let r: Vec<u16> = serde_json::from_value(previous["ramp"].clone()).map_err(|e| e.to_string())?;
                return set_ramp(&t.gdi, &r);
            }
            let Some(file) = applied["file"].as_str() else { return Ok(()) };
            unsafe {
                if let Some(remove) = f::<Remove>("mscms.dll", "ColorProfileRemoveDisplayAssociation") { remove(USER, wide(file).as_ptr(), t.adapter, t.source, 0); }
                if let Some(old) = previous["profile"].as_str() {
                    if let Some(set) = f::<SetDefault>("mscms.dll", "ColorProfileSetDisplayDefaultAssociation") { set(USER, wide(old).as_ptr(), ICC, WORKING_SPACE, t.adapter, t.source); }
                }
                if previous["user"] == json!(false) { per_user(&t.gdi, false) }
                if let Some(un) = f::<Uninstall>("mscms.dll", "UninstallColorProfileW") { un(std::ptr::null(), wide(file).as_ptr(), 1); }
            }
            let _ = std::fs::remove_file(self.dir.join(file));
            Ok(())
        }
    }

    /// Windows' own reader opens the file and calls it valid (reads only).
    #[cfg(test)]
    pub fn reads(path: &Path) -> bool {
        #[repr(C)]
        struct Profile { kind: u32, data: *const c_void, size: u32 }
        unsafe {
            let (Some(open), Some(valid), Some(close)) = (f::<unsafe extern "system" fn(*const Profile, u32, u32, u32) -> isize>("mscms.dll", "OpenColorProfileW"), f::<unsafe extern "system" fn(isize, *mut i32) -> i32>("mscms.dll", "IsColorProfileValid"), f::<unsafe extern "system" fn(isize) -> i32>("mscms.dll", "CloseColorProfile")) else { return false };
            let name = wide(&path.to_string_lossy());
            let p = Profile { kind: 1, data: name.as_ptr().cast(), size: (name.len() * 2) as u32 };
            let h = open(&p, 1, 1, 3); // read, shared, existing
            if h == 0 { return false }
            let mut ok = 0;
            let done = valid(h, &mut ok) != 0 && ok != 0;
            close(h);
            done
        }
    }
}

#[cfg(not(windows))]
mod os {
    use super::*;

    fn run(program: &str, args: &[&str]) -> Option<String> {
        // passed this way so that it reaches the host from a Flatpak, with the screen for the tools that draw on it
        let mut env = vec![("LC_ALL".to_string(), "C.UTF-8".to_string())];
        if program != "colormgr" { env.extend(obsydyn_core::host::screen_env()) }
        let out = obsydyn_core::host::command_in(program, args, None, &env).output().ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
    }
    fn way() -> Option<&'static str> {
        let desktop = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default().to_ascii_lowercase();
        if desktop.contains("gamescope") || std::env::var_os("GAMESCOPE_WAYLAND_DISPLAY").is_some() { return None }
        if desktop.contains("kde") && run("kscreen-doctor", &["-j"]).is_some() { return Some("kde") }
        if desktop.contains("gnome") && run("colormgr", &["get-devices-by-kind", "display"]).is_some() { return Some("colord") }
        if std::env::var("XDG_SESSION_TYPE").is_ok_and(|s| s == "x11") && run("xrandr", &["--verbose"]).is_some() { return Some("xrandr") }
        None
    }
    fn first_output() -> Option<String> {
        if let Some(t) = run("kscreen-doctor", &["-j"]) {
            let j: Value = serde_json::from_str(&t).ok()?;
            return j["outputs"].as_array()?.iter().find(|o| o["enabled"] == json!(true))?["name"].as_str().map(String::from);
        }
        run("xrandr", &["--query"])?.lines().find(|l| l.contains(" connected")).and_then(|l| l.split_whitespace().next().map(String::from))
    }

    pub fn current(connector: Option<&str>) -> Option<Display> {
        let method = way();
        let out = connector.map(String::from).or_else(first_output).unwrap_or_default();
        Some(Display { id: out.clone(), name: out, hdr: false, saturation: false, methods: method.into_iter().collect(), foreign: false })
    }

    pub struct System { pub dir: PathBuf }
    impl System {
        fn device(&self, display: &str) -> Result<(String, Option<String>), String> {
            let all = colord_devices(&run("colormgr", &["get-devices-by-kind", "display"]).ok_or("colormgr did not answer")?);
            let found = all.iter().find(|d| d.1 == display).or_else(|| (all.len() == 1).then(|| &all[0])).ok_or("This display is not known to the colour manager.")?;
            Ok((found.0.clone(), found.2.clone()))
        }
    }
    impl Screen for System {
        fn read(&mut self, display: &str, method: &str) -> Result<Value, String> {
            let fail = || "The current colours cannot be read, so nothing is changed.".to_string();
            match method {
                "kde" => { let (path, source) = kde_state(&run("kscreen-doctor", &["-j"]).ok_or_else(fail)?, display).ok_or_else(fail)?; Ok(json!({ "path": path, "source": source })) }
                "colord" => Ok(json!({ "profile": self.device(display)?.1 })),
                "xrandr" => { let (gamma, brightness) = xrandr_state(&run("xrandr", &["--verbose"]).ok_or_else(fail)?, display).ok_or_else(fail)?; Ok(json!({ "gamma": gamma, "brightness": brightness })) }
                _ => Err("There is no way to change colours here.".into()),
            }
        }
        fn apply(&mut self, display: &str, method: &str, _name: &str, profile: &[u8]) -> Result<Value, String> {
            let no = || "The system did not take the colours.".to_string();
            std::fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
            let file = self.dir.join(format!("obsydyn-{}.icc", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)));
            std::fs::write(&file, profile).map_err(|e| e.to_string())?;
            let path = file.to_string_lossy().into_owned();
            match method {
                "kde" => { run("kscreen-doctor", &[&format!("output.{display}.iccprofile.{path}"), &format!("output.{display}.colorProfileSource.ICC")]).ok_or_else(no)?; Ok(json!({ "path": path })) }
                "colord" => {
                    let device = self.device(display)?.0;
                    let out = run("colormgr", &["import-profile", &path]).ok_or_else(no)?;
                    let made = out.lines().find_map(|l| l.trim().strip_prefix("Object Path:").map(|v| v.trim().to_string())).ok_or_else(no)?;
                    run("colormgr", &["device-add-profile", &device, &made]).ok_or_else(no)?;
                    run("colormgr", &["device-make-profile-default", &device, &made]).ok_or_else(no)?;
                    Ok(json!({ "profile": made, "path": path }))
                }
                "xrandr" => {
                    // xrandr takes no curves: only the gamma per channel and the white can be set
                    let r = calib::vcgt(profile).ok_or_else(no)?;
                    let top = |c: usize| f32::from(r[c * 256 + 255]) / 65535.0;
                    let g: Vec<String> = (0..3).map(|c| { let mid = (f32::from(r[c * 256 + 128]) / 65535.0 / top(c)).clamp(0.05, 0.95); format!("{:.3}", ((128.0f32 / 255.0).ln() / mid.ln()).clamp(0.6, 1.6)) }).collect();
                    let bright = format!("{:.3}", top(0).max(top(1)).max(top(2)).max(0.85));
                    run("xrandr", &["--output", display, "--gamma", &g.join(":"), "--brightness", &bright]).ok_or_else(no)?;
                    Ok(json!({}))
                }
                _ => Err(no()),
            }
        }
        fn restore(&mut self, display: &str, method: &str, previous: &Value, applied: &Value) -> Result<(), String> {
            let no = || "The system did not take the old colours back.".to_string();
            match method {
                "kde" => {
                    let path = previous["path"].as_str().unwrap_or("");
                    let mut args = vec![format!("output.{display}.colorProfileSource.{}", previous["source"].as_str().unwrap_or("sRGB"))];
                    if !path.is_empty() { args.insert(0, format!("output.{display}.iccprofile.{path}")) }
                    run("kscreen-doctor", &args.iter().map(String::as_str).collect::<Vec<_>>()).ok_or_else(no)?;
                }
                "colord" => {
                    if let Some(old) = previous["profile"].as_str() {
                        let device = self.device(display)?.0;
                        let _ = run("colormgr", &["device-make-profile-default", &device, old]);
                    }
                    if let Some(made) = applied["profile"].as_str() { let _ = run("colormgr", &["delete-profile", made]); }
                }
                "xrandr" => { run("xrandr", &["--output", display, "--gamma", previous["gamma"].as_str().unwrap_or("1:1:1"), "--brightness", previous["brightness"].as_str().unwrap_or("1.0")]).ok_or_else(no)?; }
                _ => {}
            }
            if let Some(p) = applied["path"].as_str() { let _ = std::fs::remove_file(p); }
            Ok(())
        }
    }
}

#[cfg(all(windows, test))]
pub fn windows_reads(path: &Path) -> bool { os::reads(path) }

static LOCK: Mutex<()> = Mutex::new(());
fn lock() -> std::sync::MutexGuard<'static, ()> { LOCK.lock().unwrap_or_else(|e| e.into_inner()) }

fn places(dir: &Path) -> (PathBuf, os::System) { (dir.join("calib.json"), os::System { dir: dir.join("calib") }) }
fn dir(app: &tauri::AppHandle) -> Result<PathBuf, String> { app.path().app_data_dir().map_err(|e| e.to_string()) }

/// At the start: a change nobody kept (a crash) goes back.
pub fn guard(app: &tauri::AppHandle) {
    let Ok(d) = dir(app) else { return };
    std::thread::spawn(move || { let _one = lock(); let (file, mut sys) = places(&d); calib::sweep(&mut sys, &file, false) });
}

/// `obsydyn-app --calib-remove` (the uninstaller): every change of ours is taken back.
pub fn remove_all() {
    let Some(d) = crate::recorder::data_dir() else { return };
    let (file, mut sys) = places(&d);
    calib::sweep(&mut sys, &file, true);
}

#[derive(Serialize)]
pub struct Info { pub display: Option<Display>, pub record: Option<calib::Record> }

fn screen_name(window: &tauri::WebviewWindow) -> Option<String> { window.current_monitor().ok().flatten().and_then(|m| m.name().cloned()) }

#[tauri::command(async)]
pub fn calib_info(window: tauri::WebviewWindow) -> Result<Info, String> {
    let display = os::current(screen_name(&window).as_deref());
    let file = dir(window.app_handle())?.join("calib.json");
    let record = display.as_ref().and_then(|d| calib::load(&file).remove(&d.id));
    Ok(Info { display, record })
}

/// Changes the display; unless `calib_keep` comes within 15 seconds it goes back by itself.
/// `icc`: the player's own profile file instead of the values.
#[tauri::command(async)]
pub fn calib_apply(app: tauri::AppHandle, display: String, method: String, name: String, values: Values, icc: Option<String>) -> Result<(), String> {
    let d = dir(&app)?;
    let name: String = name.chars().filter(|c| !c.is_control()).take(60).collect();
    let profile = match &icc {
        Some(p) => {
            if !std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.len() <= 4 * 1024 * 1024) { return Err("That is not a colour profile Obsydyn can use.".into()) }
            let b = std::fs::read(p).map_err(|e| e.to_string())?;
            if calib::check_icc(&b).is_err() || calib::vcgt(&b).is_some_and(|r| !calib::readable(&r)) { return Err("That is not a colour profile Obsydyn can use.".into()) }
            b
        }
        None => calib::icc(&format!("Obsydyn {name}"), &values),
    };
    let attempt = {
        let _one = lock();
        let (file, mut sys) = places(&d);
        calib::apply(&mut sys, &file, &display, &method, &name, values, &profile)?
    };
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(16));
        let _one = lock();
        let (file, mut sys) = places(&d);
        calib::expire(&mut sys, &file, &display, attempt);
    });
    Ok(())
}

/// The calibrator starts: the kept calibration comes off, to be measured without it.
#[tauri::command(async)]
pub fn calib_suspend(app: tauri::AppHandle, display: String) -> Result<(), String> {
    let _one = lock();
    let (file, mut sys) = places(&dir(&app)?);
    calib::suspend(&mut sys, &file, &display)
}

/// The calibrator closes without a new one: the kept calibration comes back.
#[tauri::command(async)]
pub fn calib_resume(app: tauri::AppHandle, display: String) -> Result<(), String> {
    let _one = lock();
    let (file, mut sys) = places(&dir(&app)?);
    calib::resume(&mut sys, &file, &display)
}

#[tauri::command(async)]
pub fn calib_keep(app: tauri::AppHandle, display: String) -> Result<(), String> { let _one = lock(); calib::keep(&dir(&app)?.join("calib.json"), &display) }

#[tauri::command(async)]
pub fn calib_remove(app: tauri::AppHandle, display: String) -> Result<(), String> {
    let _one = lock();
    let (file, mut sys) = places(&dir(&app)?);
    calib::remove(&mut sys, &file, &display)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_systems_answers_are_understood() {
        let colord = "Object Path:   /org/freedesktop/ColorManager/devices/a\nType:          display\nProfile 1:     icc-123\nMetadata:      XRANDR_name=DP-1\n\nObject Path:   /org/freedesktop/ColorManager/devices/b\nMetadata:      XRANDR_name=HDMI-1\n";
        assert_eq!(colord_devices(colord), [("/org/freedesktop/ColorManager/devices/a".into(), "DP-1".into(), Some("icc-123".into())), ("/org/freedesktop/ColorManager/devices/b".into(), "HDMI-1".into(), None)]);
        let kde = r#"{"outputs":[{"name":"DP-1","iccProfilePath":"/home/p/x.icc","colorProfileSource":1}]}"#;
        assert_eq!(kde_state(kde, "DP-1"), Some(("/home/p/x.icc".into(), "ICC".into())));
        assert_eq!(kde_state(kde, "DP-2"), None);
        let x = "Screen 0: minimum 8 x 8\nHDMI-1 connected primary\n\tGamma:      1.0:1.0:1.0\n\tBrightness: 1.0\nDP-1 disconnected\n";
        assert_eq!(xrandr_state(x, "HDMI-1"), Some(("1.000:1.000:1.000".into(), "1.0".into())));
    }
}
