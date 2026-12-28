//! Both directions against samples of the website's own code (tests/fixtures/website-samples.mjs).
use super::*;
use crate::crypto::{self, KeyPair};

fn fixtures() -> Value {
    serde_json::from_str(include_str!("../tests/fixtures/website.json")).unwrap()
}

#[test]
fn what_the_website_seals_is_understood_the_same_way() {
    let f = fixtures();
    let (app, web) = (KeyPair::from_private([9; 32]), KeyPair::from_private([7; 32]));
    assert_eq!(f["appPublic"], app.public_b64());
    assert_eq!(f["webPublic"], web.public_b64());
    for (name, s) in f["samples"].as_object().unwrap() {
        let plain = crypto::open(s["blob"].as_str().unwrap(), &app, &web.public_b64()).unwrap();
        let p: Value = serde_json::from_slice(&plain).unwrap();
        assert_eq!(p, s["payload"], "{name}");
        let text = p["text"].as_str().unwrap();
        let mut want = s["read"].clone();
        let nc = want.as_object_mut().unwrap().remove("nc").is_some();
        let got = read(&p, text);
        assert_eq!(got.nc, nc, "{name}");
        assert_eq!(serde_json::to_value(&got).unwrap(), want, "{name}");
        // and the app writes the same keys back
        if name != "hostile" {
            let (key, conv) = if name == "group" { ("g", "group-1") } else { ("to", "app-user") };
            assert_eq!(wire(text, &got, key, conv), s["payload"], "{name}");
            assert_eq!(outgoing(&p, text), Some(got), "{name}");
        }
    }
}

#[test]
fn foreign_fields_are_checked_strictly() {
    let bad = fixtures()["samples"]["hostile"]["payload"].clone();
    assert_eq!(read(&bad, "x"), Extras::default());
    assert_eq!(outgoing(&bad, "x"), None, "nothing is silently left out of a message of one's own");
    let item = serde_json::json!({ "i": "A".repeat(22), "k": "photo", "m": "image/svg+xml", "s": 1, "w": 1, "h": 1, "key": "k".repeat(43), "x": "h".repeat(43) });
    assert_eq!(read(&serde_json::json!({ "media": [item] }), "").media, None);
    // ranges count UTF-16 units like the website's strings
    let fx = serde_json::json!({ "fx": { "r": [[0, 2, "big"], [0, 3, "big"], [1.5, 2, "b"]] } });
    assert_eq!(read(&fx, "👋").fx.unwrap().r, vec![(0, 2, "big".to_string())]);
}

/// Seals the same samples with the app's code. With OBSYDYN_SAMPLES_OUT set they are written for
/// `node tests/fixtures/website-samples.mjs <file>`, which opens them with the website's code.
#[test]
fn what_the_app_seals_for_the_website() {
    let f = fixtures();
    let (app, web) = (KeyPair::from_private([9; 32]), KeyPair::from_private([7; 32]));
    let mut out = Map::new();
    for (name, s) in f["samples"].as_object().unwrap().iter().filter(|(n, _)| *n != "hostile") {
        let text = s["payload"]["text"].as_str().unwrap();
        let x = read(&s["payload"], text);
        let (key, conv) = if name == "group" { ("g", "group-1") } else { ("to", "app-user") };
        let plain = serde_json::to_vec(&wire(text, &x, key, conv)).unwrap();
        out.insert(name.clone(), crypto::seal(&plain, &app, &web.public_b64()).unwrap().into());
    }
    if let Some(path) = std::env::var_os("OBSYDYN_SAMPLES_OUT") {
        std::fs::write(path, serde_json::to_vec(&Value::Object(out)).unwrap()).unwrap();
    }
}

#[test]
fn a_game_card_is_a_name_and_a_store_id_only() {
    let x = read(&json!({ "pg": { "n": "Portal 2", "k": "steam", "i": "620", "path": "C:/x.exe", "url": "x" }, "nc": 1 }), "");
    assert_eq!(x.pg, Some(PlayGame { n: "Portal 2".into(), k: "steam".into(), i: "620".into(), p: None }));
    assert!(x.nc);
    let sent = wire("t", &x, "to", "anna");
    assert_eq!(sent["pg"], json!({ "n": "Portal 2", "k": "steam", "i": "620" }));
    for bad in [json!(7), json!({ "n": "" }), json!({ "n": "\u{202e}" }), json!({ "n": "a".repeat(401) }), json!({ "n": "A", "k": "exe", "i": "1" }),
        json!({ "n": "A", "k": "steam", "i": "1 -applaunch" }), json!({ "n": "A", "k": "epic", "i": "../x" }), json!({ "n": "A", "k": 1 }), json!({ "n": "A", "k": "gog" })] {
        assert!(read(&json!({ "pg": bad.clone() }), "").pg.is_none(), "{bad}");
    }
    assert!(outgoing(&json!({ "pg": { "n": "A", "k": "exe", "i": "1" } }), "").is_none());
    assert_eq!(read(&json!({ "pg": { "n": "a\u{202e}b\nc", "k": "" } }), "").pg.unwrap().n, "abc");
}

#[test]
fn a_games_small_picture_is_kept_only_when_it_is_one() {
    let good = format!("/9j/{}=", "A".repeat(200));
    let x = read(&json!({ "pg": { "n": "A", "p": good.clone() }, "nc": 1 }), "");
    assert_eq!(x.pg.unwrap().p, Some(good));
    for bad in [json!("data:image/png;base64,AAAA"), json!("/9j/<svg>"), json!(format!("/9j/{}", "A".repeat(9000))), json!(5)] {
        let pg = read(&json!({ "pg": { "n": "A", "p": bad.clone() } }), "").pg.unwrap();
        assert!(pg.p.is_none() && pg.n == "A", "{bad}");
    }
}
