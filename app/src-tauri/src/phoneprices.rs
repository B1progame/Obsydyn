//! The wish list's latest price lines per profile, handed to a phone that joined as that profile.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Mutex};

#[derive(Serialize, Deserialize, Clone)]
pub struct Line { pub title: String, pub price: String }

static LINES: Mutex<Option<HashMap<i64, Vec<Line>>>> = Mutex::new(None);

#[tauri::command(async)]
pub fn phone_prices(profile: Option<i64>, list: Vec<Line>) {
    let Some(p) = profile else { return };
    if let Ok(mut m) = LINES.lock() { m.get_or_insert_with(Default::default).insert(p, list.into_iter().take(5).collect()); }
}

/// A game round that starts soon, per profile: its number, the game and the start time in ms.
static ROUNDS: Mutex<Option<HashMap<i64, (u64, String, i64)>>> = Mutex::new(None);

#[tauri::command(async)]
pub fn phone_round(profile: Option<i64>, title: String, at: i64) {
    let Some(p) = profile else { return };
    if let Ok(mut m) = ROUNDS.lock() {
        let m = m.get_or_insert_with(Default::default);
        let next = m.values().map(|r| r.0).max().unwrap_or(0) + 1;
        m.insert(p, (next, title.chars().take(80).collect(), at));
    }
}

/// The reminder this phone has not had yet. One that started over an hour ago is not sent any more.
pub fn round_message(account: Option<i64>, seen: &mut u64, now_ms: i64) -> Option<Value> {
    let (n, title, at) = ROUNDS.lock().ok()?.as_ref()?.get(&account?)?.clone();
    if n <= *seen || now_ms > at + 3_600_000 { return None }
    *seen = n;
    Some(json!({ "t": "round", "title": title, "at": at }))
}

/// Only the joined profile's own lines; a guest gets none.
pub fn message(account: Option<i64>) -> Value {
    let list = account.and_then(|a| LINES.lock().ok().and_then(|m| m.as_ref().and_then(|m| m.get(&a).cloned()))).unwrap_or_default();
    json!({ "t": "prices", "list": list })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_phone_sees_only_its_profiles_lines() {
        phone_prices(Some(7001), vec![Line { title: "A".into(), price: "9".into() }]);
        assert_eq!(message(Some(7001))["list"].as_array().unwrap().len(), 1);
        assert!(message(Some(7002))["list"].as_array().unwrap().is_empty());
        assert!(message(None)["list"].as_array().unwrap().is_empty());
    }

    #[test]
    fn a_round_reminder_reaches_its_own_phone_once() {
        phone_round(Some(7003), "Hades".into(), 10_000);
        let (mut mine, mut other) = (0, 0);
        assert!(round_message(Some(7004), &mut other, 0).is_none());
        assert!(round_message(None, &mut other, 0).is_none());
        assert_eq!(round_message(Some(7003), &mut mine, 0).unwrap()["title"], "Hades");
        assert!(round_message(Some(7003), &mut mine, 0).is_none(), "only once");
        assert!(round_message(Some(7003), &mut 0, 10_000 + 3_600_001).is_none(), "long over");
    }
}
