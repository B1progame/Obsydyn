//! Obsydyn Wrapped for the person's own website. The interface works the numbers out (wrapcalc.ts); this file keeps
//! only what a record may hold, leaves hidden and restricted games out once more, and puts the records into the
//! sealed "My PC" picture as far as they fit. The server never sees a readable figure.
use crate::App;
use obsydyn_core::ProfileId;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use tauri::{AppHandle, Manager};

const DATA: &str = "online_wrapped_data";
const YEARS: usize = 5;
const COVER: usize = 16_000;
/// The picture's plain size with the records in it. The sealed copy (base64) has to stay under the server's 128 K.
const ROOM: usize = 90_000;

fn text(v: &Value, max: usize) -> String {
    v.as_str().unwrap_or("").chars().filter(|c| !c.is_control()).take(max).collect()
}
fn whole(v: &Value) -> u64 {
    v.as_f64().filter(|n| n.is_finite()).map_or(0, |n| n.clamp(0.0, 1e13) as u64)
}
fn series(v: &Value, len: usize) -> Option<Value> {
    v.as_array().filter(|a| a.len() == len).map(|a| Value::from(a.iter().map(whole).collect::<Vec<_>>()))
}
fn cover(v: &Value) -> Option<&str> {
    let s = v.as_str().filter(|s| s.len() <= COVER)?;
    let body = ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,"].iter().find_map(|p| s.strip_prefix(p))?;
    body.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=')).then_some(s)
}

/// One record with the known fields only, short and bounded. Game ids stay, for the check before sending.
fn record(v: &Value) -> Option<Value> {
    let y = whole(&v["y"]);
    if !(2000..2200).contains(&y) { return None }
    let kind = match v["kind"].as_str()? { "dated" => "dated", "year" => "year", "all" => "all", _ => return None };
    let mut r = Map::new();
    r.insert("y".into(), y.into());
    r.insert("kind".into(), kind.into());
    for k in ["since", "secs", "sessions", "days"] { r.insert(k.into(), whole(&v[k]).into()); }
    for (k, n) in [("months", 12), ("weekdays", 7), ("parts", 4)] { if let Some(s) = series(&v[k], n) { r.insert(k.into(), s); } }
    r.insert("peak".into(), v["peak"].as_i64().filter(|h| (0..24).contains(h)).unwrap_or(-1).into());
    let top: Vec<Value> = v["top"].as_array().map(|l| l.iter().take(5).map(|t| json!({ "id": text(&t["id"], 200), "name": text(&t["name"], 80), "secs": whole(&t["secs"]) })).collect()).unwrap_or_default();
    r.insert("top".into(), top.into());
    if let Some(c) = cover(&v["cover"]) { r.insert("cover".into(), c.into()); }
    let l = &v["longest"];
    if l.is_object() { r.insert("longest".into(), json!({ "id": text(&l["id"], 200), "name": text(&l["name"], 80), "secs": whole(&l["secs"]), "at": whole(&l["at"]) })); }
    let mut ach = json!({ "n": whole(&v["ach"]["n"]).min(1_000_000) });
    let rare = &v["ach"]["rare"];
    if rare.is_object() {
        ach["rare"] = json!({ "id": text(&rare["id"], 200), "game": text(&rare["game"], 80), "name": text(&rare["name"], 80), "pct": rare["pct"].as_f64().filter(|p| (0.0..=100.0).contains(p)) });
    }
    r.insert("ach".into(), ach);
    if v["prev"].is_object() { r.insert("prev".into(), json!({ "y": whole(&v["prev"]["y"]), "secs": whole(&v["prev"]["secs"]) })); }
    Some(Value::Object(r))
}

/// What is kept from the interface: at most five years, newest first, one record each.
pub fn clean(data: &Value) -> Vec<Value> {
    let mut out: Vec<Value> = data["years"].as_array().map(|l| l.iter().take(20).filter_map(record).collect()).unwrap_or_default();
    out.sort_by_key(|r| std::cmp::Reverse(r["y"].as_u64()));
    out.dedup_by_key(|r| r["y"].as_u64());
    out.truncate(YEARS);
    out
}

/// Without the games in `gone`, and without any id: only names and figures leave the PC.
fn leave_out(mut r: Value, gone: &HashSet<String>) -> Value {
    let hit = |v: &Value| v["id"].as_str().is_some_and(|id| gone.contains(id));
    if r["top"].get(0).is_some_and(hit) { if let Some(o) = r.as_object_mut() { o.remove("cover"); } }
    if let Some(top) = r["top"].as_array_mut() {
        top.retain(|t| !hit(t));
        for t in top { if let Some(o) = t.as_object_mut() { o.remove("id"); } }
    }
    if hit(&r["longest"]) { if let Some(o) = r.as_object_mut() { o.remove("longest"); } }
    if hit(&r["ach"]["rare"]) { if let Some(o) = r["ach"].as_object_mut() { o.remove("rare"); } }
    for v in ["longest", "ach"] {
        let o = if v == "ach" { r["ach"].get_mut("rare").and_then(Value::as_object_mut) } else { r.get_mut(v).and_then(Value::as_object_mut) };
        if let Some(o) = o { o.remove("id"); }
    }
    r
}

/// Puts as many years into the picture as fit, newest first; a cover goes before a year does.
pub fn fit(picture: &mut Value, records: Vec<Value>) {
    let mut kept: Vec<Value> = Vec::new();
    let mut size = picture.to_string().len() + 16;
    for mut r in records {
        let mut len = r.to_string().len() + 1;
        if size + len > ROOM {
            if let Some(o) = r.as_object_mut() { o.remove("cover"); }
            len = r.to_string().len() + 1;
        }
        if size + len > ROOM { break }
        size += len;
        kept.push(r);
    }
    if !kept.is_empty() { picture["wrapped"] = kept.into(); }
}

/// Hidden in the library, or another profile's game that is not free for everyone.
fn gone(a: &App, profile: i64) -> HashSet<String> {
    let pid = ProfileId(profile);
    let mut out: HashSet<String> = a.store.get_setting(Some(&pid), "hidden").ok().flatten()
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok()).unwrap_or_default().into_iter().collect();
    for g in a.store.list_games().unwrap_or_default() {
        if g.owner.as_ref().is_some_and(|o| o != &pid) && g.share != obsydyn_core::model::SharePolicy::AlwaysAllow { out.insert(g.id.0); }
    }
    out
}

/// Adds the saved records to the "My PC" picture. `wrapv` tells the website that this PC knows how to send them.
pub fn attach(a: &App, profile: i64, picture: &mut Value) {
    picture["wrapv"] = 1.into();
    let Some(saved) = a.store.get_setting(Some(&ProfileId(profile)), DATA).ok().flatten().and_then(|s| serde_json::from_str::<Value>(&s).ok()) else { return };
    let gone = gone(a, profile);
    fit(picture, clean(&saved).into_iter().map(|r| leave_out(r, &gone)).collect());
}

#[tauri::command(async)]
pub fn online_wrapped_publish(app: AppHandle, data: Value) -> Result<(), String> {
    let profile = crate::onlinex::linked_profile(&app)?;
    let state = app.state::<std::sync::Mutex<App>>();
    let a = state.lock().map_err(|_| "store".to_string())?;
    if !crate::onlinex::shares_pc(&a, profile) { return Ok(()) }
    let kept = json!({ "years": clean(&data) }).to_string();
    // the PC's picture picks it up with its next round
    a.store.set_setting(Some(&ProfileId(profile)), DATA, &kept).map_err(|_| "store".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn year(y: u64, cover: usize) -> Value {
        json!({ "y": y, "kind": "dated", "secs": 7200.4, "months": [1,2,3,4,5,6,7,8,9,10,11,12], "weekdays": [1,2], "peak": 40,
            "cover": format!("data:image/jpeg;base64,{}", "A".repeat(cover)),
            "top": [{ "id": "secret", "name": "Hidden", "secs": 60 }, { "id": "ok", "name": "Seen", "secs": 30 }],
            "longest": { "id": "secret", "name": "Hidden", "secs": 700, "at": 1 }, "ach": { "n": 3, "rare": { "id": "secret", "game": "Hidden", "name": "x", "pct": 2.5 } },
            "path": "C:\\Users\\someone" })
    }

    #[test]
    fn only_known_bounded_fields_and_one_record_per_year() {
        let c = clean(&json!({ "years": [year(2025, 10), year(2026, 10), year(2026, 10), { "y": 2024, "kind": "evil" }, year(1, 1)] }));
        assert_eq!(c.iter().map(|r| r["y"].as_u64().unwrap()).collect::<Vec<_>>(), [2026, 2025]);
        assert!(c[0].get("path").is_none() && c[0].get("weekdays").is_none());
        assert_eq!((c[0]["secs"].as_u64(), c[0]["peak"].as_i64()), (Some(7200), Some(-1)));
        assert!(clean(&json!({ "years": [year(2026, 20_000)] }))[0].get("cover").is_none());
        assert_eq!(clean(&json!({ "years": (2000..2012).map(|y| year(y, 1)).collect::<Vec<_>>() })).len(), YEARS);
        assert!(clean(&json!({})).is_empty());
    }

    #[test]
    fn left_out_games_leave_no_trace_and_no_id_travels() {
        let r = leave_out(record(&year(2026, 10)).unwrap(), &["secret".to_string()].into());
        let t = r.to_string();
        assert!(!t.contains("Hidden") && !t.contains("secret") && !t.contains("\"id\"") && !t.contains("base64"), "{t}");
        assert_eq!(r["top"][0]["name"], "Seen");
        let r = leave_out(record(&year(2026, 10)).unwrap(), &HashSet::new()).to_string();
        assert!(r.contains("Hidden") && !r.contains("\"id\""));
    }

    #[test]
    fn the_picture_never_grows_past_its_room() {
        let mut p = json!({ "t": "pc", "games": "g".repeat(70_000) });
        fit(&mut p, clean(&json!({ "years": (2020..2025).map(|y| year(y, 15_000)).collect::<Vec<_>>() })));
        assert!(p.to_string().len() <= ROOM);
        assert_eq!(p["wrapped"].as_array().unwrap().len(), 5, "covers go first");
        let mut full = json!({ "games": "g".repeat(ROOM) });
        fit(&mut full, clean(&json!({ "years": [year(2026, 1)] })));
        assert!(full.get("wrapped").is_none());
    }
}
