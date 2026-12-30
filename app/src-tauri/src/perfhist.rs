//! Performance history: while a game runs, the PC's own numbers are noted every few seconds (frame rate when a
//! frame tool gives it, processor and graphics load and temperature, the handheld's battery). Each play is kept
//! as one session per game, with a short summary, so stutter and heat can be seen and plays compared.
//! Only the PC's sensors are read, never the game or its memory.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

/// One note: seconds since the game started, then what could be read (empty when it could not).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Sample {
    pub t: u32,
    #[serde(default)] pub fps: Option<f32>,
    #[serde(default)] pub cpu: Option<f32>,
    #[serde(default)] pub gpu: Option<f32>,
    #[serde(default)] pub cpu_t: Option<f32>,
    #[serde(default)] pub gpu_t: Option<f32>,
    #[serde(default)] pub bat: Option<u8>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Summary {
    pub avg_fps: Option<f32>,
    /// the frame rate of the slowest 1 percent of notes
    pub low_fps: Option<f32>,
    pub avg_cpu: Option<f32>,
    pub avg_gpu: Option<f32>,
    pub max_cpu_t: Option<f32>,
    pub max_gpu_t: Option<f32>,
    /// dips of the frame rate far below its usual level
    pub stutters: u32,
    /// seconds with a processor or graphics temperature in the red
    pub hot_secs: u32,
    /// battery percent used (handhelds on battery)
    pub bat_used: Option<u8>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Session {
    pub start: i64,
    pub secs: u32,
    pub points: Vec<Sample>,
    pub sum: Summary,
}

pub const HOT_CPU: f32 = 90.0;
pub const HOT_GPU: f32 = 85.0;
const KEEP: usize = 20;
const MAX_POINTS: usize = 240;
const EVERY: u64 = 5;

fn avg(v: impl Iterator<Item = f32>) -> Option<f32> {
    let (mut s, mut n) = (0.0f32, 0u32);
    for x in v { s += x; n += 1 }
    (n > 0).then(|| (s / n as f32 * 10.0).round() / 10.0)
}
fn maxf(v: impl Iterator<Item = f32>) -> Option<f32> { v.reduce(f32::max) }

/// Numbers for a list of notes. A dip counts when the frame rate falls under 60 percent of the usual (median) rate.
pub fn summarize(p: &[Sample]) -> Summary {
    let mut fps: Vec<f32> = p.iter().filter_map(|s| s.fps).filter(|f| *f > 0.0).collect();
    let mut s = Summary { avg_cpu: avg(p.iter().filter_map(|x| x.cpu)), avg_gpu: avg(p.iter().filter_map(|x| x.gpu)), max_cpu_t: maxf(p.iter().filter_map(|x| x.cpu_t)), max_gpu_t: maxf(p.iter().filter_map(|x| x.gpu_t)), ..Default::default() };
    if !fps.is_empty() {
        s.avg_fps = avg(fps.iter().copied());
        fps.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let median = fps[fps.len() / 2];
        let k = ((fps.len() as f32 * 0.01).ceil() as usize).max(1);
        s.low_fps = avg(fps.iter().take(k).copied());
        let mut inside = false;
        for f in p.iter().filter_map(|x| x.fps) {
            let low = f < median * 0.6;
            if low && !inside { s.stutters += 1 }
            inside = low;
        }
    }
    let mut prev = None;
    for x in p {
        let hot = x.cpu_t.is_some_and(|t| t >= HOT_CPU) || x.gpu_t.is_some_and(|t| t >= HOT_GPU);
        if hot { s.hot_secs += x.t.saturating_sub(prev.unwrap_or(x.t.saturating_sub(EVERY as u32))).min(60) }
        prev = Some(x.t);
    }
    let bats: Vec<u8> = p.iter().filter_map(|x| x.bat).collect();
    if let (Some(a), Some(b)) = (bats.first(), bats.last()) { if a > b { s.bat_used = Some(a - b) } }
    s
}

/// At most `max` notes, evenly spread, the first and last always kept.
pub fn downsample(p: Vec<Sample>, max: usize) -> Vec<Sample> {
    if p.len() <= max || max < 2 { return p }
    let n = p.len();
    (0..max).map(|i| p[i * (n - 1) / (max - 1)].clone()).collect()
}

/// The sessions with the new one first; only the latest few are kept. A session under 30 seconds says nothing and is dropped.
pub fn push_session(mut all: Vec<Session>, s: Session) -> Vec<Session> {
    if s.secs >= 30 && s.points.len() >= 3 { all.insert(0, s) }
    all.truncate(KEEP);
    all
}

/// Minutes of play left from battery percent used over seconds played (None when too little is known).
pub fn minutes_left(pct_now: u8, used: u8, secs: u32) -> Option<u32> {
    if used == 0 || secs < 300 { return None }
    let per_min = used as f32 / (secs as f32 / 60.0);
    Some((pct_now as f32 / per_min).round() as u32)
}

// ---------------------------------------------------------------- the recorder

struct Run { stop: Arc<AtomicBool>, pts: Arc<Mutex<Vec<Sample>>> }

fn runs() -> &'static Mutex<HashMap<String, Run>> { static R: OnceLock<Mutex<HashMap<String, Run>>> = OnceLock::new(); R.get_or_init(|| Mutex::new(HashMap::new())) }

/// Starts noting a running game's numbers.
pub fn start(game: &str) {
    let stop = Arc::new(AtomicBool::new(false));
    let pts = Arc::new(Mutex::new(Vec::<Sample>::new()));
    if let Some(old) = runs().lock().unwrap_or_else(|e| e.into_inner()).insert(game.to_string(), Run { stop: stop.clone(), pts: pts.clone() }) { old.stop.store(true, Ordering::Relaxed) }
    let g = game.to_string();
    std::thread::spawn(move || {
        let t0 = std::time::Instant::now();
        // the first reading only primes the load counters
        let _ = crate::sensors::read();
        while !stop.load(Ordering::Relaxed) {
            for _ in 0..EVERY * 4 { if stop.load(Ordering::Relaxed) { return } std::thread::sleep(Duration::from_millis(250)) }
            let r = crate::sensors::read();
            let s = Sample { t: t0.elapsed().as_secs() as u32, fps: crate::perf::live_fps(&g), cpu: r.cpu, gpu: r.gpu, cpu_t: r.cpu_temp, gpu_t: r.gpu_temp, bat: crate::startx::sys_battery().filter(|b| !b.charging).map(|b| b.pct) };
            if let Ok(mut v) = pts.lock() { v.push(s) }
        }
    });
}

fn key(game: &str) -> String { format!("perfhist:{game}") }

pub fn load(store: &obsydyn_core::store::Store, game: &str) -> Vec<Session> {
    store.get_setting(None, &key(game)).ok().flatten().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

/// The game ended: its notes become a session.
pub fn finish(store: &obsydyn_core::store::Store, game: &str, started: i64, secs: u64) {
    let Some(run) = runs().lock().unwrap_or_else(|e| e.into_inner()).remove(game) else { return };
    run.stop.store(true, Ordering::Relaxed);
    let pts = run.pts.lock().map(|v| v.clone()).unwrap_or_default();
    let sum = summarize(&pts);
    let s = Session { start: started, secs: secs as u32, points: downsample(pts, MAX_POINTS), sum };
    let all = push_session(load(store, game), s);
    if let Ok(t) = serde_json::to_string(&all) { let _ = store.set_setting(None, &key(game), &t); }
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
pub struct History { pub sessions: Vec<Session>, pub on: bool, pub now: bool, pub fps_tool: bool, pub left_min: Option<u32> }

#[tauri::command(async)]
pub fn perf_history(st: tauri::State<'_, Mutex<crate::App>>, game: String) -> Result<History, String> {
    let a = st.lock().map_err(|e| e.to_string())?;
    let sessions = load(&a.store, &game);
    let on = a.store.get_setting(None, "perfhist_off").ok().flatten().as_deref() != Some("true");
    let now = runs().lock().map(|r| r.contains_key(&game)).unwrap_or(false);
    let fps_tool = if cfg!(windows) { crate::perf::find_presentmon().is_some() } else { crate::perf::on_path("mangohud") };
    let left_min = sessions.first().and_then(|s| s.sum.bat_used.and_then(|u| crate::startx::sys_battery().and_then(|b| minutes_left(b.pct, u, s.secs))));
    Ok(History { sessions, on, now, fps_tool, left_min })
}

#[tauri::command(async)]
pub fn perf_history_clear(st: tauri::State<'_, Mutex<crate::App>>, game: String) -> Result<(), String> {
    let a = st.lock().map_err(|e| e.to_string())?;
    a.store.set_setting(None, &key(&game), "").map_err(|e| e.to_string())
}

/// The recorder is on unless the person turned it off.
pub fn enabled(store: &obsydyn_core::store::Store) -> bool { store.get_setting(None, "perfhist_off").ok().flatten().as_deref() != Some("true") }

#[cfg(test)]
mod tests {
    use super::*;

    fn s(t: u32, fps: f32) -> Sample { Sample { t, fps: Some(fps), ..Default::default() } }

    #[test]
    fn summary_finds_dips_and_the_slow_end() {
        let mut p: Vec<Sample> = (0..20).map(|i| s(i * 5, 60.0)).collect();
        p[5].fps = Some(20.0);
        p[6].fps = Some(22.0);
        p[12].fps = Some(10.0);
        let m = summarize(&p);
        assert_eq!(m.stutters, 2, "two separate dips, the first lasting two notes");
        assert_eq!(m.low_fps, Some(10.0));
        assert!(m.avg_fps.unwrap() > 50.0 && m.avg_fps.unwrap() < 60.0);
        assert_eq!(summarize(&[]), Summary::default());
        assert_eq!(summarize(&[Sample { t: 5, ..Default::default() }]).avg_fps, None, "no frame rate, no invented one");
    }

    #[test]
    fn heat_and_battery_are_counted() {
        let p = vec![
            Sample { t: 5, cpu_t: Some(70.0), gpu_t: Some(60.0), bat: Some(80), cpu: Some(50.0), ..Default::default() },
            Sample { t: 10, cpu_t: Some(92.0), bat: Some(78), cpu: Some(70.0), ..Default::default() },
            Sample { t: 15, gpu_t: Some(86.0), bat: Some(75), ..Default::default() },
        ];
        let m = summarize(&p);
        assert_eq!(m.hot_secs, 10);
        assert_eq!(m.max_cpu_t, Some(92.0));
        assert_eq!(m.max_gpu_t, Some(86.0));
        assert_eq!(m.bat_used, Some(5));
        assert_eq!(m.avg_cpu, Some(60.0));
        // a rising battery (charging) is no use
        assert_eq!(summarize(&[Sample { bat: Some(50), ..Default::default() }, Sample { t: 5, bat: Some(60), ..Default::default() }]).bat_used, None);
    }

    #[test]
    fn downsampling_keeps_the_ends() {
        let p: Vec<Sample> = (0..1000).map(|i| s(i, 1.0)).collect();
        let d = downsample(p.clone(), 240);
        assert_eq!(d.len(), 240);
        assert_eq!((d[0].t, d[239].t), (0, 999));
        assert_eq!(downsample(p[..10].to_vec(), 240).len(), 10);
    }

    #[test]
    fn sessions_are_kept_newest_first_and_short_ones_dropped() {
        let ok = |start| Session { start, secs: 600, points: vec![s(0, 1.0), s(5, 1.0), s(10, 1.0)], sum: Summary::default() };
        let mut all = vec![];
        for i in 0..25 { all = push_session(all, ok(i)) }
        assert_eq!(all.len(), KEEP);
        assert_eq!(all[0].start, 24);
        let all = push_session(all, Session { start: 99, secs: 10, points: vec![], sum: Summary::default() });
        assert_eq!(all[0].start, 24, "a play of ten seconds is not kept");
    }

    #[test]
    fn battery_time_left() {
        assert_eq!(minutes_left(50, 10, 3600), Some(300));
        assert_eq!(minutes_left(50, 0, 3600), None);
        assert_eq!(minutes_left(50, 5, 60), None);
    }

    #[test]
    fn sessions_survive_a_round_trip() {
        let sess = Session { start: 5, secs: 100, points: vec![s(5, 59.5)], sum: summarize(&[s(5, 59.5)]) };
        let t = serde_json::to_string(&vec![sess.clone()]).unwrap();
        assert_eq!(serde_json::from_str::<Vec<Session>>(&t).unwrap(), vec![sess]);
        assert!(serde_json::from_str::<Vec<Session>>("junk").is_err());
    }
}
