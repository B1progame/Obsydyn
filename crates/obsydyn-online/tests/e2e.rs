//! Against a real local worker. Needs OBSYDYN_E2E_URL (localhost), OBSYDYN_WORKER (path to
//! online/worker) and OBSYDYN_STATE (the --persist-to folder of that server):
//!   cargo test --test e2e -- --ignored --nocapture

use obsydyn_online::crypto::{self, KeyPair};
use obsydyn_online::*;
use serde_json::{json, Value};
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

struct Ctx {
    url: String,
    worker: String,
    state: String,
}

impl Ctx {
    fn sql(&self, sql: &str) {
        let out = Command::new("node")
            .args(["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "obsydyn-online", "--local", "--persist-to", &self.state, "--command", sql])
            .current_dir(&self.worker)
            .output()
            .expect("node");
        assert!(out.status.success(), "sql failed: {}", String::from_utf8_lossy(&out.stderr));
    }

    /// A request as the website makes it (bearer instead of cookie).
    fn web(&self, token: &str, method: &str, path: &str, body: Option<Value>) -> (u16, Value) {
        let req = ureq::request(method, &format!("{}{path}", self.url)).set("authorization", &format!("Bearer {token}"));
        let res = match body {
            Some(b) => req.send_json(b),
            None => req.call(),
        };
        match res {
            Ok(r) => (r.status(), r.into_json().unwrap()),
            Err(ureq::Error::Status(s, r)) => (s, r.into_json().unwrap_or(Value::Null)),
            Err(e) => panic!("{e}"),
        }
    }
}

struct Person {
    name: String,
    web_token: String,
    web_key: KeyPair,
}

fn random_token() -> String {
    KeyPair::generate().unwrap().public_b64()
}

fn sha256_hex(s: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(s.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// A user with a website session, as if they had registered there.
fn seed(ctx: &Ctx, name: &str) -> Person {
    let p = Person { name: name.into(), web_token: random_token(), web_key: KeyPair::generate().unwrap() };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis();
    ctx.sql(&format!(
        "INSERT INTO users (id,username,display_name,created_at,status) VALUES ('id_{name}','{name}','{name}',{now},'approved'); \
         INSERT INTO devices (id,user_id,pub,label,created_at,approved) VALUES ('web_{name}','id_{name}','{}','Web',{now},1); \
         INSERT INTO sessions (token_hash,user_id,device_id,created_at,expires_at,method) VALUES ('{}','id_{name}','web_{name}',{now},{},'passkey');",
        p.web_key.public_b64(),
        sha256_hex(&p.web_token),
        now + 3_600_000
    ));
    p
}

fn link(ctx: &Ctx, who: &Person, store: Arc<MemoryStore>) -> Client {
    let mut pending = PendingLink::start(Server::parse(&ctx.url).unwrap(), "Obsydyn auf Test-PC", store).unwrap();
    assert!(matches!(pending.poll().unwrap(), LinkStatus::Pending));
    let (s, info) = ctx.web(&who.web_token, "GET", &format!("/api/devices/link/{}", pending.user_code), None);
    assert_eq!(s, 200, "{info}");
    assert_eq!(crypto::short_check(info["pub"].as_str().unwrap()).unwrap(), pending.short_check);
    let (s, v) = ctx.web(&who.web_token, "POST", "/api/devices/link", Some(json!({ "code": pending.user_code, "approve": true })));
    assert_eq!(s, 200, "{v}");
    std::thread::sleep(pending.interval);
    match pending.poll().unwrap() {
        LinkStatus::Linked(c) => *c,
        _ => panic!("not linked"),
    }
}

fn next(c: &Connection, want: impl Fn(&Event) -> bool) -> Event {
    loop {
        let e = c.events().recv_timeout(Duration::from_secs(20)).expect("event");
        if want(&e) {
            return e;
        }
    }
}

#[test]
#[ignore]
fn link_friends_presence_chat_unlink() {
    let var = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} not set"));
    let ctx = Ctx { url: var("OBSYDYN_E2E_URL"), worker: var("OBSYDYN_WORKER"), state: var("OBSYDYN_STATE") };
    assert!(ctx.url.starts_with("http://localhost:"), "only a local test server");
    let tag = std::process::id();
    let server = Server::parse(&ctx.url).unwrap();
    let alice = seed(&ctx, &format!("alice{tag}"));
    let bob = seed(&ctx, &format!("bob{tag}"));
    let (alice_id, bob_id) = (format!("id_{}", alice.name), format!("id_{}", bob.name));

    // declined
    let mut pending = PendingLink::start(server.clone(), "x", Arc::new(MemoryStore::default())).unwrap();
    let (s, _) = ctx.web(&alice.web_token, "POST", "/api/devices/link", Some(json!({ "code": pending.user_code, "approve": false })));
    assert_eq!(s, 200);
    assert!(matches!(pending.poll().unwrap(), LinkStatus::Declined));

    let (a_store, b_store) = (Arc::new(MemoryStore::default()), Arc::new(MemoryStore::default()));
    let a = link(&ctx, &alice, a_store.clone());
    let b = link(&ctx, &bob, b_store.clone());
    assert!(Client::open(server.clone(), a_store.clone()).unwrap().is_some());
    assert!(Client::open(Server::parse("http://127.0.0.1:1").unwrap(), a_store.clone()).unwrap().is_none());
    let me = a.me().unwrap();
    assert_eq!((me.state, me.device_approved, me.devices.len()), (AccountState::Approved, true, 2));
    assert_eq!(me.user.id, alice_id);
    println!("linked");

    // friends
    let bc = b.connect().unwrap();
    next(&bc, |e| matches!(e, Event::Hello { .. }));
    assert_eq!(a.send_friend_request(&bob.name).unwrap(), RequestResult::Pending);
    next(&bc, |e| *e == Event::FriendsChanged);
    assert_eq!(b.friends().unwrap().incoming[0].id, alice_id);
    assert_eq!(a.friends().unwrap().outgoing[0].id, bob_id);
    b.respond_to_request(&alice_id, true).unwrap();
    assert_eq!(a.friends().unwrap().friends[0].devices.len(), 2);

    // presence and latency
    let ac = a.connect().unwrap();
    assert_eq!(next(&ac, |e| matches!(e, Event::Hello { .. })), Event::Hello { online: vec![bob_id.clone()] });
    next(&bc, |e| *e == Event::Presence { user: alice_id.clone(), online: true });
    next(&ac, |e| matches!(e, Event::Latency(_)));
    println!("presence, latency {:?}", ac.latency().unwrap());

    // chat: app to app
    let text = "Servus Bob! Ünïcode 🎮";
    let sent = a.send_text(&bob_id, text).unwrap();
    let Event::Message(env) = next(&bc, |e| matches!(e, Event::Message(_))) else { unreachable!() };
    let got = b.decrypt(&env).unwrap();
    assert_eq!((got.text.as_deref(), got.mine, got.id.as_str()), (Some(text), false, sent.msg_id.as_str()));
    // the website's device of bob got a copy it can open with the web format
    let (_, v) = ctx.web(&bob.web_token, "GET", &format!("/api/messages?conv={alice_id}"), None);
    let m = &v["messages"][0];
    let (_, me_a) = ctx.web(&alice.web_token, "GET", "/api/me", None);
    let sender = me_a["devices"].as_array().unwrap().iter().find(|d| d["id"] == m["fromDevice"]).unwrap()["pub"].as_str().unwrap().to_string();
    let plain: Value = serde_json::from_slice(&crypto::open(m["blob"].as_str().unwrap(), &bob.web_key, &sender).unwrap()).unwrap();
    assert_eq!(plain, json!({ "t": "text", "text": text, "to": bob_id }));

    // chat: website to app
    let (_, f) = ctx.web(&bob.web_token, "GET", "/api/friends", None);
    let (_, mine) = ctx.web(&bob.web_token, "GET", "/api/me", None);
    let payload = serde_json::to_vec(&json!({ "t": "text", "text": "from the web", "to": alice_id })).unwrap();
    let copies: Vec<Value> = f["friends"][0]["devices"].as_array().unwrap().iter().chain(mine["devices"].as_array().unwrap())
        .map(|d| json!({ "device": d["id"], "blob": crypto::seal(&payload, &bob.web_key, d["pub"].as_str().unwrap()).unwrap() }))
        .collect();
    let (s, v) = ctx.web(&bob.web_token, "POST", "/api/messages", Some(json!({ "to": alice_id, "copies": copies })));
    assert_eq!(s, 200, "{v}");
    let Event::Message(env) = next(&ac, |e| matches!(e, Event::Message(m) if m.from == bob_id)) else { unreachable!() };
    assert_eq!(a.decrypt(&env).unwrap().text.as_deref(), Some("from the web"));

    let history = a.history(&bob_id, None).unwrap();
    assert_eq!(history.iter().map(|m| m.text.clone().unwrap()).collect::<Vec<_>>(), [text, "from the web"]);
    assert!(history[0].mine && !history[1].mine);
    assert!(a.history(&bob_id, Some(history[0].at)).unwrap().is_empty());
    assert_eq!(b.inbox().unwrap()[0].text.as_deref(), Some("from the web"));
    println!("chat");

    let number = a.safety_number(&bob_id).unwrap();
    assert_eq!(number, b.safety_number(&alice_id).unwrap());
    let pubs = |v: &Value| v.as_array().unwrap().iter().map(|d| d["pub"].as_str().unwrap().to_string()).collect::<Vec<_>>();
    let (_, me_a) = ctx.web(&alice.web_token, "GET", "/api/me", None);
    let (_, f_a) = ctx.web(&alice.web_token, "GET", "/api/friends", None);
    let (x, y) = (pubs(&me_a["devices"]), pubs(&f_a["friends"][0]["devices"]));
    assert_eq!(number, crypto::safety_number(&x.iter().map(String::as_str).collect::<Vec<_>>(), &y.iter().map(String::as_str).collect::<Vec<_>>()));

    // a device added behind our back: one retry with the new list
    let extra = KeyPair::generate().unwrap();
    ctx.sql(&format!("INSERT INTO devices (id,user_id,pub,label,created_at,approved) VALUES ('new_{tag}','{alice_id}','{}','New',1,1)", extra.public_b64()));
    b.send_text(&alice_id, "after a new device").unwrap();
    let Event::Message(env) = next(&ac, |e| matches!(e, Event::Message(m) if m.from == bob_id)) else { unreachable!() };
    assert_eq!(a.decrypt(&env).unwrap().text.as_deref(), Some("after a new device"));

    // a device that waits for confirmation gets no copy and does not change the safety number
    let waiting = KeyPair::generate().unwrap();
    ctx.sql(&format!("INSERT INTO devices (id,user_id,pub,label,created_at,approved) VALUES ('wait_{tag}','{alice_id}','{}','Pending',1,0)", waiting.public_b64()));
    let with_new = a.safety_number(&bob_id).unwrap();
    assert_eq!(with_new, b.safety_number(&alice_id).unwrap());
    a.send_text(&bob_id, "with a pending device").unwrap();
    b.send_text(&alice_id, "back to you").unwrap();

    a.clear_conversation(&bob_id).unwrap();
    assert!(a.history(&bob_id, None).unwrap().is_empty());

    // going offline is seen
    drop(ac);
    next(&bc, |e| *e == Event::Presence { user: alice_id.clone(), online: false });
    drop(bc);

    // waiting for approval
    ctx.sql(&format!("UPDATE users SET status='waiting' WHERE id='{bob_id}'"));
    assert_eq!(b.me().unwrap().state, AccountState::Waiting);
    assert!(matches!(b.friends(), Err(Error::NotApproved)));
    next(&b.connect().unwrap(), |e| *e == Event::NotApproved);
    ctx.sql(&format!("UPDATE users SET status='approved' WHERE id='{bob_id}'"));

    b.remove_friend(&alice_id).unwrap();
    assert!(matches!(a.send_text(&bob_id, "still there?"), Err(Error::NotFriend)));
    assert!(a.traffic().sent > 0 && a.traffic().received > 0);

    // unlink really ends the session on the server and takes the device off the account
    let app_device = a.device_id().to_string();
    let listed = || ctx.web(&alice.web_token, "GET", "/api/me", None).1["devices"].as_array().unwrap().iter().any(|d| d["id"] == app_device.as_str() && !matches!(d["revoked"].as_i64(), Some(1)));
    assert!(listed());
    let raw = a_store.get("obsydyn-online.session").unwrap().unwrap();
    let token = serde_json::from_slice::<Value>(&raw).unwrap()["token"].as_str().unwrap().to_string();
    assert_eq!(ctx.web(&token, "GET", "/api/me", None).0, 200);
    a.unlink().unwrap();
    assert!(Client::open(server.clone(), a_store).unwrap().is_none());
    assert_eq!(ctx.web(&token, "GET", "/api/me", None).0, 401);

    assert!(!listed(), "the unlinked PC is gone from the device list");

    // blocked is told apart from waiting; the link is kept
    ctx.sql(&format!("UPDATE users SET blocked=1 WHERE id='{bob_id}'"));
    assert!(matches!(b.me(), Err(Error::Blocked)));
    assert!(b_store.get("obsydyn-online.session").unwrap().is_some());

    // a removed device (or an expired token): everything is wiped
    ctx.sql(&format!("UPDATE users SET blocked=0 WHERE id='{bob_id}'; DELETE FROM sessions WHERE user_id='{bob_id}'"));
    assert!(matches!(b.me(), Err(Error::Unauthorized)));
    assert!(b_store.get("obsydyn-online.session").unwrap().is_none());
    assert!(b_store.get("obsydyn-online.device-key").unwrap().is_none());
    println!("done");
}

/// Group chats in the website's format (online/APP-CONTRACT.md, part 4).
#[test]
#[ignore]
fn group_chat_in_the_website_format() {
    let var = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} not set"));
    let ctx = Ctx { url: var("OBSYDYN_E2E_URL"), worker: var("OBSYDYN_WORKER"), state: var("OBSYDYN_STATE") };
    assert!(ctx.url.starts_with("http://localhost:"), "only a local test server");
    let tag = std::process::id();
    let [alice, bob, carol] = ["ga", "gb", "gc"].map(|n| seed(&ctx, &format!("{n}{tag}")));
    let id = |p: &Person| format!("id_{}", p.name);
    let (a_store, b_store) = (Arc::new(MemoryStore::default()), Arc::new(MemoryStore::default()));
    let a = link(&ctx, &alice, a_store);
    let b = link(&ctx, &bob, b_store);
    // alice knows both, bob and carol are strangers to each other
    for other in [&bob, &carol] {
        let now = 1;
        let (x, y) = (id(&alice), id(other));
        let (status, v) = ctx.web(&alice.web_token, "POST", "/api/friends/request", Some(json!({ "username": other.name })));
        assert_eq!(status, 200, "{v} {now} {x} {y}");
        let (status, v) = ctx.web(&other.web_token, "POST", "/api/friends/respond", Some(json!({ "userId": x, "accept": true })));
        assert_eq!(status, 200, "{v} {y}");
    }
    let bc = b.connect().unwrap();
    next(&bc, |e| matches!(e, Event::Hello { .. }));
    let (s, v) = ctx.web(&alice.web_token, "POST", "/api/groups", Some(json!({ "name": "Runde", "members": [id(&bob), id(&carol)] })));
    assert_eq!(s, 200, "{v}");
    let gid = v["id"].as_str().unwrap().to_string();
    next(&bc, |e| *e == Event::GroupsChanged);
    let groups = b.groups().unwrap();
    assert_eq!((groups.len(), groups[0].members.len(), groups[0].name.as_str()), (1, 3, "Runde"));

    // app to group: every member device gets a copy the website's format opens
    let ac = a.connect().unwrap();
    next(&ac, |e| matches!(e, Event::Hello { .. }));
    let sent = a.send_group_text(&gid, "Hallo Runde 🎮").unwrap();
    let Event::Message(env) = next(&bc, |e| matches!(e, Event::Message(_))) else { unreachable!() };
    assert_eq!(env.conv, gid);
    let got = b.decrypt(&env).unwrap();
    assert_eq!((got.text.as_deref(), got.mine, got.id.as_str(), got.from.clone()), (Some("Hallo Runde 🎮"), false, sent.msg_id.as_str(), id(&alice)));
    let (_, v) = ctx.web(&carol.web_token, "GET", &format!("/api/messages?conv={gid}"), None);
    let m = &v["messages"][0];
    let (_, gl) = ctx.web(&carol.web_token, "GET", "/api/groups", None);
    let sender = gl["groups"][0]["members"].as_array().unwrap().iter().flat_map(|x| x["devices"].as_array().unwrap()).find(|d| d["id"] == m["fromDevice"]).unwrap()["pub"].as_str().unwrap().to_string();
    let plain: Value = serde_json::from_slice(&crypto::open(m["blob"].as_str().unwrap(), &carol.web_key, &sender).unwrap()).unwrap();
    assert_eq!(plain, json!({ "t": "text", "text": "Hallo Runde 🎮", "g": gid }));

    // website of a stranger (carol) to the group: bob reads it
    let post = |who: &Person, text: &str, g: &str| {
        let (_, gl) = ctx.web(&who.web_token, "GET", "/api/groups", None);
        let payload = serde_json::to_vec(&json!({ "t": "text", "text": text, "g": g })).unwrap();
        let copies: Vec<Value> = gl["groups"][0]["members"].as_array().unwrap().iter().flat_map(|x| x["devices"].as_array().unwrap())
            .map(|d| json!({ "device": d["id"], "blob": crypto::seal(&payload, &who.web_key, d["pub"].as_str().unwrap()).unwrap() })).collect();
        ctx.web(&who.web_token, "POST", &format!("/api/groups/{gid}/messages"), Some(json!({ "copies": copies })))
    };
    let (s, v) = post(&carol, "from carol", &gid);
    assert_eq!(s, 200, "{v}");
    let Event::Message(env) = next(&bc, |e| matches!(e, Event::Message(m) if m.from == id(&carol))) else { unreachable!() };
    assert_eq!(b.decrypt(&env).unwrap().text.as_deref(), Some("from carol"));
    // a copy that names another chat is not shown
    let (s, v) = post(&carol, "moved", "somewhere-else");
    assert_eq!(s, 200, "{v}");
    let Event::Message(env) = next(&bc, |e| matches!(e, Event::Message(m) if m.from == id(&carol))) else { unreachable!() };
    assert_eq!(b.decrypt(&env).unwrap().text, None);

    // long texts: what fits arrives, what does not is refused before anything is sent
    let long = "x".repeat(3500);
    a.send_group_text(&gid, &long).unwrap();
    let Event::Message(env) = next(&bc, |e| matches!(e, Event::Message(m) if m.from == id(&alice))) else { unreachable!() };
    assert_eq!(b.decrypt(&env).unwrap().text.as_deref(), Some(long.as_str()));
    // the server takes 16 KiB per copy, so every allowed text fits; one more letter than that is refused
    a.send_group_text(&gid, &"x".repeat(4000)).unwrap();
    next(&bc, |e| matches!(e, Event::Message(m) if m.from == id(&alice)));
    assert!(matches!(a.send_group_text(&gid, &"x".repeat(4001)), Err(Error::BadMessage)));
    assert!(matches!(a.send_group_text(&gid, "   "), Err(Error::BadMessage)));

    // a device added behind our back: one retry with the new list
    let extra = KeyPair::generate().unwrap();
    ctx.sql(&format!("INSERT INTO devices (id,user_id,pub,label,created_at,approved) VALUES ('gnew_{tag}','{}','{}','New',1,1)", id(&carol), extra.public_b64()));
    b.send_group_text(&gid, "after a new device").unwrap();

    // carol leaves: the next message has no copy for carol, and the history of the others stays readable
    let (s, v) = ctx.web(&carol.web_token, "DELETE", &format!("/api/groups/{gid}"), None);
    assert_eq!(s, 200, "{v}");
    a.send_group_text(&gid, "without carol").unwrap();
    let (_, v) = ctx.web(&carol.web_token, "GET", &format!("/api/messages?conv={gid}"), None);
    assert!(v["messages"].as_array().map_or(true, |m| m.is_empty()), "{v}");
    let history = a.history(&gid, None).unwrap();
    let texts: Vec<Option<&str>> = history.iter().map(|m| m.text.as_deref()).collect();
    assert!(texts.contains(&Some("without carol")) && texts.contains(&Some("from carol")), "a former member who is still a friend stays readable: {texts:?}");

    // the owner leaves: the group is gone
    let (s, v) = ctx.web(&alice.web_token, "DELETE", &format!("/api/groups/{gid}"), None);
    assert_eq!(s, 200, "{v}");
    assert!(b.groups().unwrap().is_empty());
    assert!(matches!(b.send_group_text(&gid, "anyone?"), Err(Error::NotFriend)));
}

/// Stickers, effects, reactions, "delete for everyone" and the set-up signals of direct connections.
#[test]
#[ignore]
fn chat_extras_and_file_signals() {
    use obsydyn_online::rich::{Del, Extras, React};
    let var = |n: &str| std::env::var(n).unwrap_or_else(|_| panic!("{n} not set"));
    let ctx = Ctx { url: var("OBSYDYN_E2E_URL"), worker: var("OBSYDYN_WORKER"), state: var("OBSYDYN_STATE") };
    assert!(ctx.url.starts_with("http://localhost:"), "only a local test server");
    let tag = std::process::id();
    let [alice, bob] = ["ra", "rb"].map(|n| seed(&ctx, &format!("{n}{tag}")));
    let (alice_id, bob_id) = (format!("id_{}", alice.name), format!("id_{}", bob.name));
    let a = link(&ctx, &alice, Arc::new(MemoryStore::default()));
    let b = link(&ctx, &bob, Arc::new(MemoryStore::default()));
    a.send_friend_request(&bob.name).unwrap();
    b.respond_to_request(&alice_id, true).unwrap();
    let (ac, bc) = (a.connect().unwrap(), b.connect().unwrap());
    next(&ac, |e| matches!(e, Event::Hello { .. }));
    next(&bc, |e| matches!(e, Event::Hello { .. }));
    a.friends().unwrap();

    let arrive = || {
        let Event::Message(env) = next(&bc, |e| matches!(e, Event::Message(_))) else { unreachable!() };
        b.decrypt(&env).unwrap()
    };
    let sticker = Extras { sticker: Some("gg".into()), nc: true, ..Default::default() };
    let first = a.send_rich(&bob_id, false, "GG", &sticker).unwrap();
    let got = arrive();
    assert_eq!((got.text.as_deref(), got.extras.sticker.as_deref(), got.id.as_str()), (Some(""), Some("gg"), first.msg_id.as_str()));

    let re = Extras { re: Some(React { id: first.msg_id.clone(), r: "heart".into() }), ..Default::default() };
    a.send_rich(&bob_id, false, "Reaction: heart", &re).unwrap();
    let got = arrive();
    assert_eq!((got.text.as_deref(), got.extras.re.map(|r| r.r)), (Some(""), Some("heart".to_string())), "never shown as text");

    let del = Extras { del: Some(Del { id: first.msg_id.clone(), at: first.at }), ..Default::default() };
    a.send_rich(&bob_id, false, "Message deleted", &del).unwrap();
    a.delete_message(&first.msg_id, true).unwrap();
    assert!(arrive().extras.del.is_some());
    let history = b.history(&alice_id, None).unwrap();
    assert!(history.iter().all(|m| m.id != first.msg_id), "every copy of the message left the server");
    assert_eq!(history.len(), 2, "the reaction and the delete remain for devices that were away");

    // set-up of a direct connection, both ways
    // bob has two devices (the website's and the app's); only the app's is connected here
    let to_bob = from_device_of(&b);
    assert!(a.peers(&bob_id).iter().any(|(u, d)| *u == bob_id && *d == to_bob), "bob's app is among those who can be asked");
    let offer = json!({ "k": "offer", "f": "A".repeat(22), "sid": "sid-1", "sdp": "v=0" });
    assert!(a.send_signal(&bob_id, &to_bob, offer).unwrap(), "delivered to a connected device");
    let Event::P2p { from, from_device, blob } = next(&bc, |e| matches!(e, Event::P2p { .. })) else { unreachable!() };
    let (conv, s) = b.open_signal(&from, &from_device, &blob).expect("opens");
    assert_eq!((conv.as_str(), s["k"].as_str()), (alice_id.as_str(), Some("offer")));
    assert!(b.send_signal(&alice_id, &from_device, json!({ "k": "no", "sid": "sid-1" })).unwrap());
    let Event::P2p { from, from_device, blob } = next(&ac, |e| matches!(e, Event::P2p { .. })) else { unreachable!() };
    assert_eq!(a.open_signal(&from, &from_device, &blob).unwrap().0, bob_id);
    println!("stun: {:?}", a.stun().unwrap());
    assert!(a.stun().unwrap().iter().all(|u| u.starts_with("stun:")));

    // blocked: nothing reaches the other side, not even the set-up of a connection
    b.set_blocked(&alice_id, true).unwrap();
    a.friends().unwrap();
    assert!(!a.send_signal(&bob_id, &to_bob, json!({ "k": "no", "sid": "sid-2" })).unwrap_or(false));
    b.friends().unwrap();
    assert!(!b.send_signal(&alice_id, &from_device_of(&a), json!({ "k": "no", "sid": "sid-3" })).unwrap_or(false));
}

fn from_device_of(c: &Client) -> String {
    c.me().unwrap().device_id
}
