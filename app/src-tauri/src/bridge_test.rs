//! Test only: this module exists under `cfg(test)` alone, so no release build contains it. It lets a headless
//! browser drive the real crate and the real chat and call code against a LOCAL server, one JSON line per
//! request on stdin and per answer or event on stdout (lines starting with `@@`). No port is opened.
//!
//!   OBSYDYN_BRIDGE_URL=http://localhost:PORT OBSYDYN_BRIDGE_DIR=<scratch> <test binary> bridge --ignored --nocapture

use std::io::BufRead;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use obsydyn_online::{Client, Event, LinkStatus, MemoryStore, PendingLink, Server};
use serde_json::{json, Value};

use crate::{callx, chatx};

fn out(v: Value) {
    println!("@@{v}");
}
fn emit(event: &str, payload: Value) {
    out(json!({ "event": event, "payload": payload }));
}

#[derive(Default)]
struct Bridge {
    url: String,
    dir: PathBuf,
    pending: Mutex<Option<PendingLink>>,
    client: Mutex<Option<Client>>,
    engine: Mutex<Option<crate::enginex::Engine>>,
}

/// The call engine, run by the app's own pipe code. Its program comes from the test ("program|argument|..."):
/// this switch exists only in the test build, a release has no way to point the app at another program.
fn engine_send(b: &Arc<Bridge>, name: &str, data: Value) -> Result<(), String> {
    let mut slot = b.engine.lock().unwrap();
    if slot.as_ref().is_some_and(|e| !e.running()) { *slot = None; }
    if slot.is_none() {
        let line = std::env::var("OBSYDYN_BRIDGE_ENGINE").map_err(|_| "engine")?;
        let mut parts = line.split('|');
        let mut cmd = std::process::Command::new(parts.next().unwrap_or_default());
        cmd.args(parts);
        let host = b.clone();
        *slot = Some(crate::enginex::Engine::start(cmd, Arc::new(move |c, a| {
            if c == "chat_store_get" || c == "chat_store_put" { return crate::enginex::stored(&host.dir.join("chatmedia"), c, a) }
            answer(&host, c, a)
        }), Arc::new(|v| emit("engine", v)))?);
    }
    slot.as_ref().unwrap().send(name, data)
}

const PROFILE: i64 = 1;

fn message(conv: &str, from: &str, me: &str, id: &str, at: i64, text: Option<String>, extras: &obsydyn_online::rich::Extras) -> Value {
    let mut m = serde_json::to_value(extras).unwrap_or_else(|_| json!({}));
    let text = text.map(|t| if extras.nc || extras.is_control() { String::new() } else { t });
    for (k, v) in [("id", json!(id)), ("conv", json!(conv)), ("from", json!(from)), ("mine", json!(from == me)), ("at", json!(at)), ("text", json!(text))] {
        m[k] = v;
    }
    m
}

fn view(c: &Client) -> Value {
    let f = c.friends().ok();
    let groups = c.groups().unwrap_or_default();
    let person = |u: &Value| json!({ "id": u["id"], "username": u["username"], "name": u["displayName"], "online": true, "unread": 0 });
    let friends: Vec<Value> = f.iter().flat_map(|f| &f.friends).map(|x| person(&serde_json::to_value(&x.user).unwrap())).collect();
    let groups: Vec<Value> = groups.iter().map(|g| json!({ "id": g.id, "name": g.name, "unread": 0,
        "owner": g.owner, "members": g.members.iter().map(|m| person(&serde_json::to_value(&m.user).unwrap())).collect::<Vec<_>>() })).collect();
    json!({ "available": true, "linked": true, "restricted": false, "approved": true, "chat": true, "parentPin": false,
        "web": std::env::var("OBSYDYN_BRIDGE_URL").unwrap_or_default(), "account": "approved", "connected": true, "latencyMs": 5, "shortCheck": "", "profile": PROFILE,
        "me": { "id": c.user_id(), "username": "appuser", "name": "Player", "online": true, "unread": 0 },
        "friends": friends, "incoming": [], "outgoing": [], "unread": 0, "groups": groups })
}

static SAY: std::sync::Mutex<Option<obsydyn_online::Sayer>> = std::sync::Mutex::new(None);

fn listen(c: Client) {
    std::thread::spawn(move || {
        let conn = c.connect().expect("connect");
        *SAY.lock().unwrap() = Some(conn.sayer());
        for event in conn.events() {
            match event {
                Event::Message(envelope) => {
                    let Ok(m) = c.decrypt(&envelope) else { continue };
                    if !m.mine { let _ = c.ack(std::slice::from_ref(&m.id)); }
                    let msg = message(&m.conv, &m.from, c.user_id(), &m.id, m.at, m.text.clone(), &m.extras);
                    emit("online-message", json!({ "profile": PROFILE, "name": "Friend", "message": msg }));
                }
                Event::P2p { from, from_device, blob } => {
                    if let Some((conv, signal)) = chatx::signalled(&c, &from, &from_device, &blob) {
                        emit("online-p2p", json!({ "profile": PROFILE, "from": from, "device": from_device, "conv": conv, "signal": signal }));
                    }
                }
                Event::CallSignal { raw, .. } | Event::Party { raw } => {
                    if let Some(push) = c.open_call(&raw) {
                        emit("online-call", json!({ "profile": PROFILE, "push": push }));
                    }
                }
                Event::Hello { .. } => {
                    emit("online-call", json!({ "profile": PROFILE, "push": { "type": "hello" } }));
                    emit("online", json!(null));
                }
                Event::Typing { from } => emit("online-typing", json!({ "profile": PROFILE, "from": from })),
                Event::Delivered { conv, ids } => emit("online-delivered", json!({ "profile": PROFILE, "conv": conv, "ids": ids })),
                Event::Plans { from, invite } => emit("online-plans", json!({ "profile": PROFILE, "from": from, "invite": invite })),
                Event::PlanRemind { id } => emit("online-plans", json!({ "profile": PROFILE, "remind": id })),
                _ => emit("online", json!(null)),
            }
        }
    });
}

fn answer(b: &Arc<Bridge>, cmd: &str, a: &Value) -> Result<Value, String> {
    let s = |k: &str| a.get(k).and_then(Value::as_str).unwrap_or_default().to_string();
    let e = |e: obsydyn_online::Error| e.to_string();
    if cmd == "link_start" {
        let store = Arc::new(MemoryStore::default());
        let pending = PendingLink::start(Server::parse(&b.url).map_err(e)?, "Obsydyn auf Test-PC", store).map_err(e)?;
        let code = pending.user_code.clone();
        *b.pending.lock().unwrap() = Some(pending);
        return Ok(json!(code));
    }
    if cmd == "link_poll" {
        let mut pending = b.pending.lock().unwrap();
        let p = pending.as_mut().ok_or("nothing")?;
        std::thread::sleep(p.interval);
        let LinkStatus::Linked(c) = p.poll().map_err(e)? else { return Err("waiting".into()) };
        listen((*c).clone());
        *b.client.lock().unwrap() = Some(*c);
        return Ok(json!(true));
    }
    if cmd == "engine_available" { return Ok(json!(std::env::var_os("OBSYDYN_BRIDGE_ENGINE").is_some())) }
    if cmd == "engine_send" { return engine_send(b, &s("name"), a["data"].clone()).map(|_| Value::Null) }
    if cmd == "engine_stop" { drop(b.engine.lock().unwrap().take()); return Ok(Value::Null) }
    let c = b.client.lock().unwrap().clone().ok_or("unlinked")?;
    let store = b.dir.join("chatmedia");
    let file = |key: &str| chatx::file_of(key).map(|n| store.join(n)).ok_or_else(|| "message".to_string());
    Ok(match cmd {
        "online_state" => view(&c),
        "online_history" => {
            let user = s("user");
            let (history, delivered) = c.history_marked(&user).map_err(e)?;
            c.ack(&history.iter().filter(|m| !m.mine).map(|m| m.id.clone()).collect::<Vec<_>>()).map_err(e)?;
            let list: Vec<Value> = history.iter().map(|m| {
                let mut v = message(&m.conv, &m.from, c.user_id(), &m.id, m.at, m.text.clone(), &m.extras);
                if m.mine { v["status"] = json!(if delivered.contains(&m.id) { "delivered" } else { "sent" }); }
                v
            }).collect();
            json!(list)
        }
        "chat_send" => {
            let user = s("user");
            let group = c.groups().map_err(e)?.iter().any(|g| g.id == user);
            let (id, at, text, extras) = chatx::send_on(&c, &user, group, &a["payload"])?;
            message(&user, c.user_id(), c.user_id(), &id, at, Some(text), &extras)
        }
        "chat_delete" => {
            c.delete_message(&s("id"), a["all"] == true).map_err(e)?;
            json!(null)
        }
        "chat_peers" => json!(chatx::peers_on(&c, &s("conv"))),
        "chat_signal" => json!(chatx::signal_on(&c, &s("conv"), &s("device"), &a["signal"])?),
        "chat_stun" => json!(c.stun().unwrap_or_default()),
        "chat_store_get" => json!({ "bytes": std::fs::read(file(&s("key"))?).unwrap_or_default() }),
        "chat_store_put" => {
            let data: Vec<u8> = serde_json::from_value(a["bytes"].clone()).map_err(|_| "message")?;
            chatx::put(&store, &s("key"), &data, chatx::LIMIT)?;
            json!(null)
        }
        "chat_store_del" => {
            let _ = std::fs::remove_file(file(&s("key"))?);
            json!(null)
        }
        // the system dialog is the one thing replaced: the files are the ones the test names
        "chat_pick" => json!(std::env::var("OBSYDYN_BRIDGE_PICK").unwrap_or_default().split(';').filter(|p| !p.is_empty())
            .filter_map(|p| chatx::source(PROFILE, p.into(), String::new(), None)).collect::<Vec<_>>()),
        "chat_source_read" => json!({ "bytes": chatx::read_offered(PROFILE, a["token"].as_u64().unwrap_or(0) as usize, a["offset"].as_u64().unwrap_or(0))? }),
        "chat_store_keys" => json!(chatx::names(&store).map(|(n, _)| chatx::key_of(&n)).filter(|k| k.starts_with(&s("prefix"))).collect::<Vec<_>>()),
        "chat_social" => crate::socialx::run(&c, false, &s("what"), &a["args"])?,
        "online_typing" => { if let Some(say) = SAY.lock().unwrap().as_ref() { say.typing(&s("user")) } json!(null) }
        "online_send" => {
            let user = s("user");
            let group = c.groups().map_err(e)?.iter().any(|g| g.id == user);
            let sent = if group { c.send_group_text(&user, &s("text")) } else { c.send_text(&user, &s("text")) }.map_err(e)?;
            let mut v = message(&user, c.user_id(), c.user_id(), &sent.msg_id, sent.at, Some(s("text")), &Default::default());
            v["status"] = json!("sent");
            v
        }
        "online_open" => { out(json!({ "event": "opened", "page": s("page"), "user": s("user") })); json!(null) }
        "manage_mine" => json!({ "managed": false }),
        "call_api" => callx::request_on(&c, PROFILE, &s("method"), &s("path"), a.get("body").filter(|v| !v.is_null()).cloned())?,
        "call_me" => callx::me_on(&c, PROFILE)?,
        _ => return Err("unknown".into()),
    })
}

#[test]
#[ignore]
fn bridge() {
    let url = std::env::var("OBSYDYN_BRIDGE_URL").expect("OBSYDYN_BRIDGE_URL");
    assert!(url.starts_with("http://localhost:") || url.starts_with("http://127.0.0.1:"), "only against this computer");
    let dir = PathBuf::from(std::env::var("OBSYDYN_BRIDGE_DIR").expect("OBSYDYN_BRIDGE_DIR"));
    let b = Arc::new(Bridge { url, dir, ..Default::default() });
    out(json!({ "event": "ready" }));
    for line in std::io::stdin().lock().lines() {
        let Ok(req) = serde_json::from_str::<Value>(&line.expect("stdin")) else { continue };
        let b = b.clone();
        std::thread::spawn(move || match answer(&b, req["cmd"].as_str().unwrap_or_default(), &req["args"]) {
            Ok(v) => out(json!({ "id": req["id"], "ok": v })),
            Err(e) => out(json!({ "id": req["id"], "err": e })),
        });
    }
}
