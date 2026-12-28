//! This PC for the website test (online/scripts/pc-check.mjs): the real client against a local server,
//! with a fake launcher that starts no game and only says which one it was asked for.
//!   cargo test --test pc -- --ignored --nocapture

use obsydyn_online::pics::{self, Pic};
use obsydyn_online::remote::CommandGuard;
use obsydyn_online::*;
use serde_json::json;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as i64
}

const LIBRARY: [(&str, &str); 3] = [("g-rocket", "Rocket League"), ("g-celeste", "Celeste"), ("g-portal", "Portal 2")];

fn publish(client: &Client, running: Option<&str>) {
    let games: Vec<_> = LIBRARY.iter().map(|(id, title)| json!({ "id": id, "title": title, "min": 120 })).collect();
    let snapshot = json!({ "t": "pc", "v": 1, "at": now(), "name": "Test-PC", "allowStart": true, "running": running, "games": games,
        "drives": [{ "name": "C:", "free": 200_000_000_000u64, "total": 1_000_000_000_000u64 }],
        "downloads": [{ "title": "Big Game", "pct": 40.0, "state": "active" }],
        // the Wrapped rides in the same sealed picture
        "wrapv": 1, "wrapped": [{ "y": 2026, "kind": "dated", "since": 0, "secs": 360000, "sessions": 90, "days": 60, "peak": 21, "months": [600,600,0,0,0,0,0,0,0,0,1800,3000], "weekdays": [600,600,600,600,900,1500,1200], "parts": [300,900,3600,1200],
            "top": [{ "name": "Sealed Star", "secs": 180000 }, { "name": "Celeste", "secs": 90000 }], "longest": { "name": "Sealed Star", "secs": 14400, "at": 1780000000000i64 }, "ach": { "n": 41, "rare": { "game": "Celeste", "name": "Farewell", "pct": 3.2 } } }] });
    println!("PUBLISHED {}", client.publish_pc(&snapshot).unwrap());
}

fn trophies(client: &Client) {
    let list = json!({ "t": "trophies", "v": 1, "earned": 12, "total": 40, "games": 3,
        "showcase": [{ "name": "Night owl", "game": "Celeste", "at": now() }], "latest": [{ "name": "Explorer", "game": "Portal 2", "at": now() }] });
    client.publish_trophies(&list).unwrap();
    let own = json!({ "t": "mytrophies", "v": 1, "items": [{ "name": "Night owl", "game": "Celeste", "at": now() }, { "name": "Explorer", "game": "Portal 2", "at": now() }] });
    client.publish_trophy_list(&own).unwrap();
    println!("TROPHIES");
}

/// With OBSYDYN_PICS set: `<library id>.jpg` in that folder goes up as that game's picture.
fn pictures(client: &Client) {
    let Ok(dir) = std::env::var("OBSYDYN_PICS") else { return };
    let dir = std::path::Path::new(&dir);
    let list: Vec<Pic> = LIBRARY.iter().filter_map(|(id, title)| Some(Pic { id: id.to_string(), title: title.to_string(), jpeg: std::fs::read(dir.join(format!("{id}.jpg"))).ok()? })).collect();
    let (mut packs, fresh) = pics::plan(&[], &list);
    for group in fresh {
        let (pack, bytes) = pics::seal_pack(&group.into_iter().cloned().collect::<Vec<_>>()).unwrap();
        client.upload_pic_pack(&pack, &bytes).unwrap();
        packs.push(pack);
    }
    client.publish_pic_index(&packs).unwrap();
    let (there, devices) = client.pics_on_server().unwrap();
    println!("PICTURES {} {} {}", list.len(), there.len(), devices.len());
}

#[test]
#[ignore]
fn pc_for_the_website() {
    let url = std::env::var("OBSYDYN_E2E_URL").expect("OBSYDYN_E2E_URL");
    assert!(url.starts_with("http://localhost:"), "only a local test server");
    let server = Server::parse(&url).unwrap();
    let mut pending = PendingLink::start(server, "Obsydyn auf Test-PC", Arc::new(MemoryStore::default())).unwrap();
    println!("CODE {}", pending.user_code);
    let started = Instant::now();
    let client = loop {
        assert!(started.elapsed() < Duration::from_secs(120), "nobody confirmed the code");
        if let LinkStatus::Linked(c) = pending.poll().unwrap() {
            break *c;
        }
        std::thread::sleep(Duration::from_secs(1));
    };
    client.me().unwrap();
    let connection = client.connect().unwrap();
    publish(&client, None);
    pictures(&client);
    trophies(&client);
    let mut guard = CommandGuard::default();
    while started.elapsed() < Duration::from_secs(420) {
        let Ok(event) = connection.events().recv_timeout(Duration::from_millis(500)) else { continue };
        match event {
            Event::PcCommand { from_device, blob } => {
                let plain = match client.open_command(&from_device, &blob) {
                    Ok(p) => p,
                    Err(why) => {
                        println!("REFUSED {why:?}");
                        continue;
                    }
                };
                match guard.check(&plain, client.device_id(), now()) {
                    Ok(r) => match LIBRARY.iter().find(|(id, _)| *id == r.game_id) {
                        Some((id, title)) => {
                            println!("LAUNCH {id}");
                            client.send_result(&from_device, &r.nonce, "started").unwrap();
                            publish(&client, Some(title));
                        }
                        None => client.send_result(&from_device, &r.nonce, "unknown_game").unwrap(),
                    },
                    Err(why) => println!("REFUSED {why:?}"),
                }
            }
            Event::FriendsChanged => trophies(&client),
            Event::DevicesChanged => {
                let _ = client.me();
                publish(&client, None);
            }
            Event::SignedOut => {
                println!("SIGNEDOUT");
                return;
            }
            _ => {}
        }
    }
}
