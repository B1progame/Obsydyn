//! A PC for web/scripts/history-pc-check.mjs: one line of JSON in, one out. Debug builds, local server only.
//!   cargo run -p obsydyn-online --example history -- http://localhost:9281 <folder for the kept file>

use obsydyn_online::history::{Kept, Notes};
use obsydyn_online::{Client, LinkStatus, MemoryStore, PendingLink, Server};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::Arc;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let base = args.get(1).expect("server");
    assert!(base.starts_with("http://localhost:"), "only a local test server");
    let file = PathBuf::from(args.get(2).expect("folder")).join("history.kept");
    let store = Arc::new(MemoryStore::default());
    let mut pending: Option<PendingLink> = None;
    let mut client: Option<Client> = None;
    let mut notes = Notes::default();
    let fail = |e: obsydyn_online::Error| json!({ "error": e.to_string() });
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let q: Value = serde_json::from_str(&line).unwrap_or_default();
        let s = |k: &str| q[k].as_str().unwrap_or_default().to_string();
        let answer = match (s("op").as_str(), client.as_ref()) {
            ("link", _) => match PendingLink::start(Server::parse(base).expect("server"), "Obsydyn auf Testrechner", store.clone()) {
                Ok(p) => {
                    let a = json!({ "code": p.user_code, "check": p.short_check, "url": p.verify_url_complete });
                    pending = Some(p);
                    a
                }
                Err(e) => fail(e),
            },
            ("poll", _) => match pending.as_mut().map(PendingLink::poll) {
                Some(Ok(LinkStatus::Linked(c))) => {
                    let a = json!({ "linked": true, "device": c.device_id(), "user": c.user_id() });
                    client = Some(*c);
                    a
                }
                Some(Err(e)) => fail(e),
                _ => json!({ "linked": false }),
            },
            ("step", Some(c)) => {
                let mut sent = Vec::new();
                match c.transfer_step(&mut notes, &file, &mut |_| {}, &mut |k, d, t| sent.push(format!("{k} {d}/{t}"))) {
                    Ok(view) => json!({ "view": view, "progress": sent }),
                    Err(e) => fail(e),
                }
            }
            ("ask", Some(c)) => c.history_ask(None).map(|id| json!({ "id": id })).unwrap_or_else(fail),
            ("answer", Some(c)) => c.transfer_answer(&mut notes, &s("id"), &s("code"), q["yes"] == true).map(|()| json!({ "ok": true })).unwrap_or_else(fail),
            ("send", Some(c)) => c.send_text(&s("to"), &s("text")).map(|m| json!({ "id": m.msg_id })).unwrap_or_else(fail),
            // what the app shows of a chat: what was brought over, then what the server has for this PC
            ("chat", Some(c)) => match c.history(&s("conv"), None) {
                Ok(server) => match Kept::load(&file, c) {
                    Ok(mut kept) => {
                        kept.heard(&server);
                        json!({ "kept": kept.chats.get(&s("conv")), "server": server.iter().map(|m| m.text.clone()).collect::<Vec<_>>() })
                    }
                    Err(e) => fail(e),
                },
                Err(e) => fail(e),
            },
            _ => json!({ "error": "not linked" }),
        };
        println!("{answer}");
        let _ = std::io::stdout().flush();
    }
}
