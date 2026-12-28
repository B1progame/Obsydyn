//! Shareable button layouts: one small `.obsydyn-layout` file (JSON) holds a remap layout, the game it
//! was made for and the kind of controller. Importing checks everything: size, format, version, and that
//! every button name is one of the sixteen known ones. Nothing in the file is ever run or opened.
use serde::Serialize;
use serde_json::{json, Value};

pub const EXT: &str = "obsydyn-layout";
const FORMAT: &str = "obsydyn-layout";
const MAX_BYTES: usize = 8 * 1024;

/// What an imported file holds, after it passed the checks.
#[derive(Serialize, Debug, PartialEq)]
pub struct Imported {
    /// the layout as the saved JSON text, e.g. `{"a":"b","b":"a"}`
    pub layout: String,
    pub game: String,
    /// "xbox", "playstation" or "any"
    pub controller: String,
}

fn clean(s: &str, max: usize) -> String { s.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string() }

/// The file's text for a layout (the saved JSON text of it). Only valid entries are written.
pub fn build(layout: &str, game: &str, controller: &str) -> String {
    let l = crate::remap::Layout::parse(layout);
    let map: serde_json::Map<String, Value> = crate::remap::NAMES.iter().enumerate()
        .filter(|(i, _)| l.target(*i) != *i)
        .map(|(i, n)| (n.to_string(), Value::String(crate::remap::NAMES[l.target(i)].to_string())))
        .collect();
    let controller = match controller { "playstation" | "xbox" => controller, _ => "any" };
    serde_json::to_string_pretty(&json!({ "format": FORMAT, "version": 1, "game": clean(game, 80), "controller": controller, "layout": map })).unwrap_or_default()
}

/// Checks a file's text. Errors say what is wrong in words for the person.
pub fn parse(text: &str) -> Result<Imported, String> {
    if text.len() > MAX_BYTES { return Err("This file is too big to be a button layout.".into()) }
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| "This is not a button layout file.".to_string())?;
    if v["format"].as_str() != Some(FORMAT) { return Err("This is not a button layout file.".into()) }
    match v["version"].as_u64() {
        Some(1) => {}
        Some(_) => return Err("This layout was made by a newer Obsydyn. Update Obsydyn to use it.".into()),
        None => return Err("This is not a button layout file.".into()),
    }
    let Value::Object(map) = &v["layout"] else { return Err("The file has no layout in it.".into()) };
    if map.len() > crate::remap::NAMES.len() { return Err("The layout has too many entries.".into()) }
    let known = |n: &str| crate::remap::NAMES.contains(&n);
    let mut out = serde_json::Map::new();
    for (k, t) in map {
        let Some(t) = t.as_str() else { return Err("The layout has a button that is not understood.".into()) };
        if !known(k) || !known(t) { return Err("The layout names a button Obsydyn does not have.".into()) }
        if k != t { out.insert(k.clone(), Value::String(t.to_string())); }
    }
    let controller = match v["controller"].as_str() { Some(c @ ("playstation" | "xbox")) => c, _ => "any" };
    Ok(Imported { layout: Value::Object(out).to_string(), game: clean(v["game"].as_str().unwrap_or(""), 80), controller: controller.into() })
}

/// Reads at most one byte more than a layout may have, whatever the file claims about its size.
fn read_limited(p: &std::path::Path) -> Result<String, String> {
    use std::io::Read;
    let unreadable = |_| "The file could not be read.".to_string();
    let f = std::fs::File::open(p).map_err(unreadable)?;
    if !f.metadata().map_err(unreadable)?.is_file() { return Err("The file could not be read.".into()) }
    let mut bytes = Vec::new();
    f.take(MAX_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(unreadable)?;
    if bytes.len() > MAX_BYTES { return Err("This file is too big to be a button layout.".into()) }
    String::from_utf8(bytes).map_err(|_| "This is not a button layout file.".into())
}

/// Asks where to save a layout and writes it. `None` when the person cancelled.
#[tauri::command]
pub async fn layout_export(app: tauri::AppHandle, layout: String, game: String, controller: String, name: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let text = build(&layout, &game, &controller);
    let file: String = name.chars().map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' { c } else { '-' }).collect::<String>().trim().chars().take(60).collect();
    let file = if file.is_empty() { "layout".to_string() } else { file };
    let d = app.dialog().file().set_title("Save button layout").set_file_name(format!("{file}.{EXT}")).add_filter("Obsydyn layout", &[EXT]);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(p) = d.blocking_save_file().and_then(|f| f.into_path().ok()) else { return Ok(None) };
        // always the right extension, whatever was typed
        let p = if p.extension().and_then(|e| e.to_str()) == Some(EXT) { p } else { p.with_extension(EXT) };
        std::fs::write(&p, text).map_err(|e| e.to_string())?;
        Ok(Some(p.display().to_string()))
    }).await.map_err(|e| e.to_string())?
}

/// Asks for a layout file and checks it. `None` when the person cancelled.
#[tauri::command]
pub async fn layout_import(app: tauri::AppHandle) -> Result<Option<Imported>, String> {
    use tauri_plugin_dialog::DialogExt;
    let d = app.dialog().file().set_title("Open button layout").add_filter("Obsydyn layout", &[EXT]);
    tauri::async_runtime::spawn_blocking(move || {
        let Some(p) = d.blocking_pick_file().and_then(|f| f.into_path().ok()) else { return Ok(None) };
        parse(&read_limited(&p)?).map(Some)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_layout_survives_a_round_trip() {
        let t = build(r#"{"a":"b","b":"a","x":"x","zz":"a"}"#, "Hollow Skies", "playstation");
        let i = parse(&t).unwrap();
        assert_eq!(i.game, "Hollow Skies");
        assert_eq!(i.controller, "playstation");
        let v: Value = serde_json::from_str(&i.layout).unwrap();
        assert_eq!(v, json!({ "a": "b", "b": "a" }));
    }

    #[test]
    fn an_empty_layout_is_fine() {
        let i = parse(&build("", "", "weird")).unwrap();
        assert_eq!((i.layout.as_str(), i.controller.as_str()), ("{}", "any"));
    }

    #[test]
    fn bad_files_are_refused_with_a_reason() {
        for bad in ["", "nope", "[]", r#"{"format":"x","version":1,"layout":{}}"#, r#"{"format":"obsydyn-layout","layout":{}}"#, r#"{"format":"obsydyn-layout","version":1}"#,
            r#"{"format":"obsydyn-layout","version":1,"layout":{"a":"zzz"}}"#, r#"{"format":"obsydyn-layout","version":1,"layout":{"a":5}}"#, r#"{"format":"obsydyn-layout","version":1,"layout":[]}"#] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert!(parse(r#"{"format":"obsydyn-layout","version":2,"layout":{}}"#).unwrap_err().contains("newer"));
        assert!(parse(&" ".repeat(9000)).unwrap_err().contains("too big"));
    }

    #[test]
    fn a_big_file_is_not_read_in_full() {
        let p = std::env::temp_dir().join(format!("obsydyn-layout-test-{}", std::process::id()));
        std::fs::write(&p, vec![b'x'; MAX_BYTES * 3]).unwrap();
        assert!(read_limited(&p).unwrap_err().contains("too big"));
        std::fs::write(&p, build(r#"{"a":"b"}"#, "", "xbox")).unwrap();
        assert!(parse(&read_limited(&p).unwrap()).is_ok());
        let _ = std::fs::remove_file(&p);
        assert!(read_limited(&p).is_err());
    }

    #[test]
    fn text_in_names_is_cleaned() {
        let i = parse(r#"{"format":"obsydyn-layout","version":1,"game":"A\u0007B\nC","controller":"x","layout":{"a":"a","up":"down"}}"#).unwrap();
        assert_eq!(i.game, "ABC");
        assert_eq!(i.layout, r#"{"up":"down"}"#);
    }
}
