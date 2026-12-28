//! Developers: what Obsydyn does with Obsydyn Lite, against a test server on this computer. Nothing is kept.
//! `OBSYDYN_LITE_PIPE=... cargo run --example handoff -- [approve]`

use obsydyn_online::{local, LinkStatus, MemoryStore, PendingLink, Server};
use std::sync::Arc;

fn main() {
    if std::env::var("OBSYDYN_LITE_PIPE").is_err() {
        return println!("set OBSYDYN_LITE_PIPE: this example never talks to an installed Obsydyn Lite");
    }
    let offer = match local::who() {
        Ok(o) => o,
        Err(e) => return println!("WHO {e:?}"),
    };
    println!("ACCOUNT {} {} {} picture={}", offer.account.id, offer.account.name, offer.server, offer.account.picture.is_some());
    if std::env::args().nth(1).as_deref() != Some("approve") {
        return;
    }
    let server = Server::parse(&offer.server).expect("server");
    let mut link = PendingLink::start(server, "Obsydyn auf Testplatz", Arc::new(MemoryStore::default())).expect("start");
    println!("CODE {}", link.user_code);
    if let Err(e) = local::approve(&offer, &link.user_code) {
        return println!("APPROVE {e:?}");
    }
    println!("REPLAY {:?}", local::approve(&offer, &link.user_code));
    for _ in 0..10 {
        match link.poll() {
            Ok(LinkStatus::Linked(c)) => {
                println!("LINKED {} same={}", c.user_id(), c.user_id() == offer.account.id);
                println!("UNLINK {}", c.unlink().is_ok());
                return;
            }
            Ok(LinkStatus::Pending) => std::thread::sleep(std::time::Duration::from_secs(1)),
            Ok(_) => return println!("DECLINED"),
            Err(e) => return println!("ERR {e}"),
        }
    }
    println!("STILL PENDING");
}
