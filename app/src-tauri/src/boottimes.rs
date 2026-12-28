//! How long starts take, per game: measured only where Obsydyn can see it, a game started through its
//! store's link (from the start until the game's own program appears). The last ten are kept.

use super::{err, Shared};
use serde::Serialize;

const KEEP: usize = 10;

/// Adds one start to the stored list ("" or junk: a new list), newest last.
pub fn push(old: &str, secs: u32) -> String {
    let mut v: Vec<u32> = serde_json::from_str(old).unwrap_or_default();
    v.push(secs);
    let extra = v.len().saturating_sub(KEEP);
    v.drain(..extra);
    serde_json::to_string(&v).unwrap_or_default()
}

#[derive(Serialize)]
pub struct Boot { game: String, secs: Vec<u32> }

#[tauri::command(async)]
pub fn boot_times(app: Shared) -> Result<Vec<Boot>, String> {
    let a = app.lock().map_err(err)?;
    Ok(a.store.all_settings(None).map_err(err)?.into_iter().filter_map(|(k, v)| Some(Boot { game: k.strip_prefix("boot:")?.to_string(), secs: serde_json::from_str(&v).ok()? })).collect())
}

#[cfg(test)]
mod tests {
    #[test]
    fn keeps_the_last_ten() {
        let mut s = String::from("junk");
        for i in 0..12 { s = super::push(&s, i) }
        assert_eq!(s, "[2,3,4,5,6,7,8,9,10,11]");
    }
}
