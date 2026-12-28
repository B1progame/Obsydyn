//! What the hardware is doing, for the Control Center while a game runs: CPU load and temperature,
//! GPU load and temperature, memory. Readings a system does not give stay empty.
use serde::Serialize;
use std::sync::Mutex;
use sysinfo::{Components, CpuRefreshKind, MemoryRefreshKind, RefreshKind, System};

#[derive(Serialize, Default, Debug)]
pub struct Reading {
    pub cpu: Option<f32>,
    pub cpu_temp: Option<f32>,
    pub gpu: Option<f32>,
    pub gpu_temp: Option<f32>,
    pub gpu_name: String,
    pub mem_used: u64,
    pub mem_total: u64,
}

static SYS: Mutex<Option<System>> = Mutex::new(None);

fn gpu_nvidia() -> Option<(f32, f32, String)> {
    #[cfg(windows)]
    let exe = std::path::PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| "C:/Windows".into())).join("System32").join("nvidia-smi.exe");
    #[cfg(not(windows))]
    let exe = std::path::PathBuf::from("nvidia-smi");
    let mut c = obsydyn_core::host::command(exe);
    c.args(["--query-gpu=temperature.gpu,utilization.gpu,name", "--format=csv,noheader,nounits"]);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let o = c.output().ok().filter(|o| o.status.success())?;
    let t = String::from_utf8_lossy(&o.stdout);
    let p: Vec<&str> = t.lines().next()?.split(',').map(str::trim).collect();
    Some((p.first()?.parse().ok()?, p.get(1)?.parse().ok()?, p.get(2).unwrap_or(&"").to_string()))
}

#[cfg(target_os = "linux")]
fn gpu_amd() -> Option<(f32, f32, String)> {
    for e in std::fs::read_dir("/sys/class/drm").ok()?.flatten() {
        let d = e.path().join("device");
        let Ok(busy) = std::fs::read_to_string(d.join("gpu_busy_percent")) else { continue };
        let temp = std::fs::read_dir(d.join("hwmon")).ok().and_then(|mut h| h.next()).and_then(|h| h.ok()).and_then(|h| std::fs::read_to_string(h.path().join("temp1_input")).ok()).and_then(|t| t.trim().parse::<f32>().ok()).map(|t| t / 1000.0);
        return Some((temp.unwrap_or(f32::NAN), busy.trim().parse().ok()?, "AMD".into()));
    }
    None
}
#[cfg(not(target_os = "linux"))]
fn gpu_amd() -> Option<(f32, f32, String)> { None }

pub fn read() -> Reading {
    let mut g = SYS.lock().unwrap_or_else(|e| e.into_inner());
    if g.is_none() { *g = System::new_with_specifics(RefreshKind::nothing().with_cpu(CpuRefreshKind::nothing().with_usage()).with_memory(MemoryRefreshKind::nothing().with_ram())).ok() }
    let Some(sys) = g.as_mut() else { return Reading::default() };
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    let mut r = Reading { cpu: Some(sys.global_cpu_usage()), mem_used: sys.used_memory(), mem_total: sys.total_memory(), ..Default::default() };
    if let Some((t, u, n)) = gpu_nvidia().or_else(gpu_amd) {
        r.gpu_temp = (!t.is_nan()).then_some(t);
        r.gpu = Some(u);
        r.gpu_name = n;
    }
    let Ok(comps) = Components::new_with_refreshed_list() else { return r };
    r.cpu_temp = (&comps).into_iter().filter(|c| { let l = c.label().to_lowercase(); l.contains("cpu") || l.contains("package") || l.contains("tctl") || l.contains("k10temp") || l.contains("coretemp") }).filter_map(|c| c.temperature()).filter(|t| *t > 5.0 && *t < 120.0).reduce(f32::max)
        .or_else(|| (&comps).into_iter().filter_map(|c| c.temperature()).filter(|t| *t > 5.0 && *t < 120.0).reduce(f32::max));
    r
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "reads this machine's hardware"]
    fn prints_a_reading() {
        let _ = super::read();
        std::thread::sleep(std::time::Duration::from_millis(400));
        println!("{:?}", super::read());
    }
}
