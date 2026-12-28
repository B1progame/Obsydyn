//! "Does it run on my PC?": what this PC has, and a store page's published requirements. The comparison
//! is made in the interface (lib/compat.ts); nothing about this PC is sent anywhere, the store only
//! learns which game was asked for.

use serde::Serialize;

#[derive(Serialize, Clone, Default)]
pub struct Gpu { pub name: String, pub vram_mb: u64 }

#[derive(Serialize, Default)]
pub struct PcSpecs {
    /// "windows" or "linux"
    pub os: &'static str,
    /// 10 or 11 on Windows, 0 when not known
    pub windows: u32,
    pub x64: bool,
    pub cpu: String,
    pub cores: usize,
    pub threads: usize,
    pub ghz: f32,
    pub ram_mb: u64,
    pub gpus: Vec<Gpu>,
    /// free space on the drive that has the most, 0 when not known
    pub free_mb: u64,
}

#[cfg(windows)]
fn gpus() -> Vec<Gpu> {
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};
    let Ok(f) = (unsafe { CreateDXGIFactory1::<IDXGIFactory1>() }) else { return vec![] };
    let mut v: Vec<Gpu> = Vec::new();
    for i in 0..8 {
        let Ok(a) = (unsafe { f.EnumAdapters1(i) }) else { break };
        let Ok(d) = (unsafe { a.GetDesc1() }) else { continue };
        if d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 { continue }
        let end = d.Description.iter().position(|&c| c == 0).unwrap_or(d.Description.len());
        let name = String::from_utf16_lossy(&d.Description[..end]);
        if !v.iter().any(|g| g.name == name) { v.push(Gpu { name, vram_mb: (d.DedicatedVideoMemory >> 20) as u64 }) }
    }
    v
}

/// The driver's own names where Linux has them: NVIDIA's proc file, else the kernel's product name.
#[cfg(not(windows))]
fn gpus() -> Vec<Gpu> {
    let mut v = Vec::new();
    for e in std::fs::read_dir("/proc/driver/nvidia/gpus").into_iter().flatten().flatten() {
        let t = std::fs::read_to_string(e.path().join("information")).unwrap_or_default();
        if let Some(n) = t.lines().find_map(|l| l.strip_prefix("Model:")) { v.push(Gpu { name: n.trim().into(), vram_mb: 0 }) }
    }
    for e in std::fs::read_dir("/sys/class/drm").into_iter().flatten().flatten() {
        let d = e.path().join("device");
        let Ok(n) = std::fs::read_to_string(d.join("product_name")) else { continue };
        let vram = std::fs::read_to_string(d.join("mem_info_vram_total")).ok().and_then(|s| s.trim().parse::<u64>().ok()).unwrap_or(0);
        if !n.trim().is_empty() && !v.iter().any(|g: &Gpu| g.name == n.trim()) { v.push(Gpu { name: n.trim().into(), vram_mb: vram >> 20 }) }
    }
    v
}

/// Windows 11 still calls itself version 10; only the build number tells them apart.
fn windows_version(build: &str) -> u32 {
    match build.split(['.', ' ']).filter_map(|p| p.parse::<u32>().ok()).max() {
        Some(b) if b >= 22000 => 11,
        Some(b) if b >= 10000 => 10,
        _ => 0,
    }
}

fn read() -> PcSpecs {
    use sysinfo::{CpuRefreshKind, Disks, MemoryRefreshKind, RefreshKind, System};
    let s = System::new_with_specifics(RefreshKind::nothing().with_cpu(CpuRefreshKind::nothing().with_frequency()).with_memory(MemoryRefreshKind::nothing().with_ram())).ok();
    let cpu = s.as_ref().and_then(|s| s.cpus().first());
    PcSpecs {
        os: if cfg!(windows) { "windows" } else { "linux" },
        windows: if cfg!(windows) { windows_version(&System::kernel_version().unwrap_or_default()) } else { 0 },
        x64: cfg!(target_pointer_width = "64"),
        cpu: cpu.map(|c| c.brand().trim().to_string()).unwrap_or_default(),
        cores: System::physical_core_count().unwrap_or(0),
        threads: s.as_ref().map_or(0, |s| s.cpus().len()),
        ghz: cpu.map(|c| c.frequency() as f32 / 1000.0).unwrap_or(0.0),
        ram_mb: s.as_ref().map_or(0, |s| s.total_memory() >> 20),
        gpus: gpus(),
        free_mb: Disks::new_with_refreshed_list().ok().and_then(|d| (&d).into_iter().filter(|d| !d.is_removable()).map(|d| d.available_space() >> 20).max()).unwrap_or(0),
    }
}

#[tauri::command]
pub async fn pc_specs() -> Result<PcSpecs, String> { tauri::async_runtime::spawn_blocking(read).await.map_err(|e| e.to_string()) }

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Requirements { pub minimum: String, pub recommended: String }

/// Steam sends the two texts as HTML, or an empty list when a page has none.
fn parse(v: &serde_json::Value, appid: &str, key: &str) -> Requirements {
    let r = &v[appid]["data"][key];
    let text = |k: &str| r[k].as_str().unwrap_or_default().chars().take(4000).collect();
    Requirements { minimum: text("minimum"), recommended: text("recommended") }
}

/// The requirements a Steam page publishes, in German or English (the two the comparison reads).
#[tauri::command]
pub async fn store_requirements(appid: String, german: bool) -> Result<Requirements, String> {
    if appid.is_empty() || appid.len() > 12 || !appid.chars().all(|c| c.is_ascii_digit()) { return Err("not a Steam game".into()) }
    tauri::async_runtime::spawn_blocking(move || {
        let url = format!("https://store.steampowered.com/api/appdetails?appids={appid}&l={}", if german { "german" } else { "english" });
        let agent = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(12)).build();
        let v: serde_json::Value = agent.get(&url).set("User-Agent", "Obsydyn").call().map_err(|_| "The store did not answer")?.into_json().map_err(|_| "The store did not answer")?;
        // many games publish only Windows requirements; Linux then judges by those (Proton)
        let own = parse(&v, &appid, if cfg!(windows) { "pc_requirements" } else { "linux_requirements" });
        Ok(if own.minimum.is_empty() { parse(&v, &appid, "pc_requirements") } else { own })
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_11_is_told_by_its_build() {
        assert_eq!(windows_version("26100"), 11);
        assert_eq!(windows_version("19045"), 10);
        assert_eq!(windows_version(""), 0);
    }

    #[test]
    fn a_page_without_requirements_gives_empty_texts() {
        let v = serde_json::json!({ "1": { "data": { "pc_requirements": [] } }, "2": { "data": { "pc_requirements": { "minimum": "<ul></ul>" } } } });
        assert_eq!(parse(&v, "1", "pc_requirements"), Requirements::default());
        assert_eq!(parse(&v, "2", "pc_requirements").minimum, "<ul></ul>");
    }

    #[test]
    fn this_pc_is_read() {
        let s = read();
        assert!(s.ram_mb > 0 && s.threads > 0 && !s.cpu.is_empty());
    }
}
