//! The PC's own volume and screen brightness at night, only when the profile switched that on. What was set
//! before is written down and put back: in the morning, when switched off, and when Obsydyn closes.
use crate::sysctl;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::Manager;

/// One setting held for the night: what it was before and what Obsydyn set.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Held { pub was: f32, pub set: f32 }

#[derive(Serialize, Deserialize, Default, Debug)]
pub struct State { pub volume: Option<Held>, pub brightness: Option<Held> }

#[derive(Debug, PartialEq)]
pub enum Act { Nothing, Set(f32) }

/// What to do with one setting. Night only ever lowers. A value the person changed in the night stays theirs.
pub fn step(held: &mut Option<Held>, want: Option<f32>, now: f32) -> Act {
    let same = |a: f32, b: f32| (a - b).abs() < 0.015;
    match (want, *held) {
        (Some(w), None) => {
            if now <= w { return Act::Nothing }
            *held = Some(Held { was: now, set: w });
            Act::Set(w)
        }
        // the night's level was changed in the settings; a hand-turned knob is left alone
        (Some(w), Some(h)) => {
            if same(h.set, w) || !same(now, h.set) { return Act::Nothing }
            let w = w.min(h.was);
            *held = Some(Held { set: w, ..h });
            Act::Set(w)
        }
        (None, Some(h)) => {
            *held = None;
            if same(now, h.set) { Act::Set(h.was) } else { Act::Nothing }
        }
        (None, None) => Act::Nothing,
    }
}

#[cfg(windows)]
mod screen {
    use windows_sys::Win32::Devices::Display::{DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR, GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR};
    use windows_sys::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTOPRIMARY};
    use windows_sys::Win32::Foundation::POINT;

    fn with<T>(f: impl FnOnce(&PHYSICAL_MONITOR) -> Option<T>) -> Option<T> {
        unsafe {
            let m = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            let mut n = 0;
            if GetNumberOfPhysicalMonitorsFromHMONITOR(m, &mut n) == 0 || n == 0 { return None }
            let mut list: Vec<PHYSICAL_MONITOR> = vec![std::mem::zeroed(); n as usize];
            if GetPhysicalMonitorsFromHMONITOR(m, n, list.as_mut_ptr()) == 0 { return None }
            let out = f(&list[0]);
            DestroyPhysicalMonitors(n, list.as_ptr());
            out
        }
    }
    /// 0..1 of the screen's own range; None where the screen does not take orders (most TVs).
    pub fn get() -> Option<f32> {
        with(|p| {
            let (mut lo, mut cur, mut hi) = (0, 0, 0);
            (unsafe { GetMonitorBrightness(p.hPhysicalMonitor, &mut lo, &mut cur, &mut hi) } != 0 && hi > lo).then(|| (cur - lo) as f32 / (hi - lo) as f32)
        })
    }
    pub fn set(v: f32) {
        with(|p| {
            let (mut lo, mut cur, mut hi) = (0, 0, 0);
            if unsafe { GetMonitorBrightness(p.hPhysicalMonitor, &mut lo, &mut cur, &mut hi) } != 0 && hi > lo {
                unsafe { SetMonitorBrightness(p.hPhysicalMonitor, lo + (v.clamp(0.0, 1.0) * (hi - lo) as f32).round() as u32) };
            }
            Some(())
        });
    }
}
// KDE's own brightness service, else brightnessctl where it is installed (linuxdesk.rs)
#[cfg(target_os = "linux")]
mod screen {
    pub fn get() -> Option<f32> { crate::linuxdesk::brightness() }
    pub fn set(v: f32) { crate::linuxdesk::set_brightness(v) }
}
#[cfg(not(any(windows, target_os = "linux")))]
mod screen {
    pub fn get() -> Option<f32> { None }
    pub fn set(_: f32) {}
}

static LOCK: Mutex<()> = Mutex::new(());

/// The way from one level to the next in small steps, ending exactly on it.
fn ramp(from: f32, to: f32, steps: u32) -> impl Iterator<Item = f32> {
    (1..=steps).map(move |i| if i == steps { to } else { from + (to - from) * i as f32 / steps as f32 })
}

fn fade(from: f32, to: f32, soft: bool, mut set: impl FnMut(f32)) {
    for v in ramp(from, to, if soft { 20 } else { 1 }) {
        set(v);
        if soft { std::thread::sleep(std::time::Duration::from_millis(150)); }
    }
}

fn apply(app: &tauri::AppHandle, volume: Option<f32>, brightness: Option<f32>, soft: bool) {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(file) = app.path().app_data_dir().map(|d| d.join("night_pc.json")) else { return };
    let old = std::fs::read_to_string(&file).ok();
    // nothing wanted and nothing held: the sound and screen are not even asked
    if volume.is_none() && brightness.is_none() && old.is_none() { return }
    let mut s: State = old.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let mut sound = None;
    let mut light = None;
    if let Some(now) = sysctl::audio().volume {
        if let Act::Set(v) = step(&mut s.volume, volume, now) { sound = Some((now, v)); }
    }
    if brightness.is_some() || s.brightness.is_some() {
        if let Some(now) = screen::get() {
            if let Act::Set(v) = step(&mut s.brightness, brightness, now) { light = Some((now, v)); }
        }
    }
    if s.volume.is_none() && s.brightness.is_none() { let _ = std::fs::remove_file(&file); }
    else if let Ok(t) = serde_json::to_string(&s) { let _ = std::fs::write(&file, t); }
    // written down first, then changed: a crash on the way still knows what to put back
    if let Some((now, v)) = sound { fade(now, v, soft, |x| { let _ = sysctl::set_volume(x); }); }
    if let Some((now, v)) = light { fade(now, v, soft, screen::set); }
}

/// Puts back what the night changed (Obsydyn is closing).
pub fn restore(app: &tauri::AppHandle) { apply(app, None, None, false) }

#[derive(Serialize)]
pub struct NightPcInfo { pub brightness: Option<f32> }

#[tauri::command(async)]
pub fn night_pc_info() -> NightPcInfo { NightPcInfo { brightness: screen::get() } }

/// volume and brightness 0..1; none = give back what was there before.
#[tauri::command(async)]
pub fn night_pc(app: tauri::AppHandle, volume: Option<f32>, brightness: Option<f32>) {
    apply(&app, volume.map(|v| v.clamp(0.0, 1.0)), brightness.map(|v| v.clamp(0.0, 1.0)), true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_way_down_is_gentle_and_ends_exactly_on_the_night_level() {
        let v: Vec<f32> = ramp(0.8, 0.3, 20).collect();
        assert_eq!((v.len(), *v.last().unwrap()), (20, 0.3));
        assert!(v.windows(2).all(|w| w[1] <= w[0] && w[0] - w[1] < 0.03));
        assert_eq!(ramp(0.8, 0.3, 1).collect::<Vec<_>>(), [0.3]);
    }

    #[test]
    fn lowered_at_night_and_put_back_in_the_morning() {
        let mut h = None;
        assert_eq!(step(&mut h, Some(0.25), 0.6), Act::Set(0.25));
        assert_eq!(step(&mut h, Some(0.25), 0.25), Act::Nothing);
        assert_eq!(step(&mut h, None, 0.25), Act::Set(0.6));
        assert!(h.is_none());
    }

    #[test]
    fn never_louder_and_a_hand_change_stays() {
        let mut h = None;
        assert_eq!(step(&mut h, Some(0.5), 0.2), Act::Nothing);
        assert!(h.is_none());
        step(&mut h, Some(0.25), 0.6);
        assert_eq!(step(&mut h, Some(0.25), 0.8), Act::Nothing);
        assert_eq!(step(&mut h, None, 0.8), Act::Nothing);
        assert!(h.is_none());
    }

    #[test]
    fn a_new_night_level_is_followed_up_to_the_day_value() {
        let mut h = None;
        step(&mut h, Some(0.25), 0.6);
        assert_eq!(step(&mut h, Some(0.9), 0.25), Act::Set(0.6));
        assert_eq!(h, Some(Held { was: 0.6, set: 0.6 }));
    }
}
