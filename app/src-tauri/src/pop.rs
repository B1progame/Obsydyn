//! The trophy pop-up shown over a game: a small window at the top right, always on top, that
//! takes no focus and no clicks, and closes itself after a few seconds.
use serde::Deserialize;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "pop";
const W: f64 = 560.0;
const H: f64 = 150.0;

#[derive(Deserialize, serde::Serialize)]
pub struct Pop {
    pub name: String,
    pub desc: String,
    pub icon: String,
    pub tier: String,
    pub game: String,
    /// the button helper card (helper.rs): a larger card with the buttons of the game and of the controller
    #[serde(default)]
    pub card: Option<serde_json::Value>,
}

pub fn show(app: &AppHandle, p: &Pop) -> Result<(), String> {
    // with Obsydyn's window closed nothing is drawn
    if !crate::gate::main_alive(app) { return Ok(()) }
    // the button card is wider and as tall as its rows need, and stays longer
    let rows = p.card.as_ref().and_then(|c| c["rows"].as_array()).map(|r| r.len()).unwrap_or(0);
    let (ww, hh, stay) = if p.card.is_some() { (640.0, 150.0 + 46.0 * ((rows + 1) / 2) as f64, 10_500u64) } else { (W, H, 6500u64) };
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.close(); }
    let data = serde_json::to_string(p).map_err(|e| e.to_string())?;
    let mon = app.get_webview_window("main").and_then(|m| m.current_monitor().ok().flatten()).or_else(|| app.primary_monitor().ok().flatten());
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("pop.html".into()))
        .title("Trophy")
        .inner_size(ww, hh)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .visible(false)
        .initialization_script(format!("window.__pop = {data};"))
        .build()
        .map_err(|e| e.to_string())?;
    if let Some(m) = mon {
        let s = m.scale_factor();
        let x = m.position().x + m.size().width as i32 - ((ww + 28.0) * s) as i32;
        let y = m.position().y + (28.0 * s) as i32;
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    #[cfg(target_os = "linux")]
    let over_game = !app.get_webview_window("main").is_some_and(|m| m.is_focused().unwrap_or(false));
    let _ = w.show();
    crate::gate::click_through(&w);
    // under Wayland a new window always takes the focus: the game hears its controller only with it
    #[cfg(target_os = "linux")]
    if over_game { std::thread::spawn(|| { std::thread::sleep(std::time::Duration::from_millis(200)); crate::linuxdesk::focus_back(); }); }
    let h = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(stay));
        if let Some(w) = h.get_webview_window(LABEL) { let _ = w.close(); }
    });
    Ok(())
}
