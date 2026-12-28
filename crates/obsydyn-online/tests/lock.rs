//! The child's PC for the parents' lock test (review/pruefung/rest28/lock-check.mjs): the real client against a
//! local server, driven by one command per line on stdin. The same process holds the parent's secret, as the
//! family PC does.  cargo test --test lock -- --ignored --nocapture

use obsydyn_online::*;
use serde_json::json;
use std::io::{BufRead, Write};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn say(line: String) {
    println!("{line}");
    let _ = std::io::stdout().flush();
}

fn why<T>(r: Result<T>) -> String {
    match r {
        Ok(_) => "ok".into(),
        Err(Error::Api { status, code }) => format!("{status}:{code}"),
        Err(e) => format!("{e:?}"),
    }
}

#[test]
#[ignore]
fn pc_under_a_parents_lock() {
    let url = std::env::var("OBSYDYN_E2E_URL").expect("OBSYDYN_E2E_URL");
    assert!(url.starts_with("http://localhost:"), "only a local test server");
    let server = Server::parse(&url).unwrap();
    let store = Arc::new(MemoryStore::default());
    let mut pending = PendingLink::start(server.clone(), "Kinder-PC", store.clone()).unwrap();
    say(format!("CODE {}", pending.user_code));
    let started = Instant::now();
    let client = loop {
        assert!(started.elapsed() < Duration::from_secs(120), "nobody confirmed the code");
        if let LinkStatus::Linked(c) = pending.poll().unwrap() {
            break *c;
        }
        std::thread::sleep(Duration::from_secs(1));
    };
    client.me().unwrap();
    say("LINKED".into());

    let (tx, commands) = std::sync::mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(std::result::Result::ok) {
            let _ = tx.send(line);
        }
    });
    let mut connection = Some(client.connect().unwrap());
    while started.elapsed() < Duration::from_secs(600) {
        if let Some(c) = &connection {
            while let Ok(event) = c.events().try_recv() {
                if !matches!(event, Event::Latency(_)) {
                    say(format!("EVENT {}", format!("{event:?}").split([' ', '(', '{']).next().unwrap_or("")));
                }
            }
        }
        let Ok(line) = commands.recv_timeout(Duration::from_millis(200)) else { continue };
        let (cmd, arg) = line.trim().split_once(' ').unwrap_or((line.trim(), ""));
        match cmd {
            "offer" => say(format!("OFFERED {}", why(manage::offer(&client, &server, store.as_ref(), "Familien-PC")))),
            "lock" | "unlock" => {
                let change = json!({ "locked": cmd == "lock", "for": "open", "tz": "Europe/Berlin" });
                say(format!("SET {}", why(manage::parent_set(&server, store.as_ref(), &change))));
            }
            "state" => say(format!(
                "STATE locked={} chat={} friend={}",
                client.lock_state().map(|l| l.locked.to_string()).unwrap_or_else(|e| format!("{e:?}")),
                why(client.send_text(arg, "Hallo vom PC")),
                why(client.send_friend_request("niemand_hier")),
            )),
            "offline" => {
                connection = None;
                say("OFFLINE".into());
            }
            "online" => {
                connection = Some(client.connect().unwrap());
                say("ONLINE".into());
            }
            "quit" => return,
            _ => say("UNKNOWN".into()),
        }
    }
}
