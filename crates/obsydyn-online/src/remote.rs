//! "Start on my PC": the only command this PC takes from anywhere. It is one sealed JSON object
//! `{"t":"start","id":…,"to":…,"at":…,"nonce":…}` from one of the person's own approved devices.
//! The id names a game of this PC's own library; there is no path, argument, address or shell text,
//! and any other field makes the whole command invalid.

use crate::crypto::{self, KeyPair};
use crate::model::Device;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// A command older (or further in the future) than this is refused.
pub const MAX_AGE_MS: i64 = 60_000;
/// Accepted commands per minute.
pub const PER_MINUTE: usize = 4;
/// How long a nonce is remembered: well past the age limit.
const REMEMBER_MS: i64 = 10 * MAX_AGE_MS;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The sender is not one of this person's own approved devices.
    NotOwnDevice,
    /// Not sealed by that device for this one.
    Unreadable,
    /// Not exactly a start command.
    NotStart,
    WrongDevice,
    Expired,
    Replay,
    TooMany,
}

impl Refusal {
    /// The status word the website understands.
    pub fn status(self) -> &'static str {
        match self {
            Refusal::Expired => "expired",
            Refusal::TooMany => "rate_limited",
            _ => "error",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartRequest {
    pub game_id: String,
    pub nonce: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raw {
    t: String,
    id: String,
    to: String,
    at: i64,
    nonce: String,
}

/// Opens a command only with the key of the claimed sender, taken from the person's own approved devices.
pub fn open_from_own(blob: &str, me: &KeyPair, from_device: &str, own: &[(Device, bool)]) -> Result<Vec<u8>, Refusal> {
    let sender = own.iter().find(|(d, approved)| *approved && d.id == from_device).ok_or(Refusal::NotOwnDevice)?;
    crypto::open(blob, me, &sender.0.public_key).map_err(|_| Refusal::Unreadable)
}

fn plain_word(s: &str, max: usize) -> bool {
    !s.is_empty() && s.len() <= max && !s.chars().any(char::is_control)
}

/// Remembers what was already asked, so a command works once and only a few come through per minute.
#[derive(Debug, Default, Serialize, Deserialize)]
pub struct CommandGuard {
    seen: VecDeque<(String, i64)>,
}

impl CommandGuard {
    /// `plain` is what [`open_from_own`] returned; `my_device` this PC's device id.
    pub fn check(&mut self, plain: &[u8], my_device: &str, now_ms: i64) -> Result<StartRequest, Refusal> {
        let c: Raw = serde_json::from_slice(plain).map_err(|_| Refusal::NotStart)?;
        if c.t != "start" || !plain_word(&c.id, 200) || !plain_word(&c.nonce, 64) || c.nonce.len() < 16 {
            return Err(Refusal::NotStart);
        }
        if c.to != my_device {
            return Err(Refusal::WrongDevice);
        }
        if (now_ms - c.at).abs() > MAX_AGE_MS {
            return Err(Refusal::Expired);
        }
        self.seen.retain(|(_, t)| now_ms - t < REMEMBER_MS);
        if self.seen.iter().any(|(n, _)| *n == c.nonce) {
            return Err(Refusal::Replay);
        }
        if self.seen.iter().filter(|(_, t)| now_ms - t < 60_000).count() >= PER_MINUTE {
            return Err(Refusal::TooMany);
        }
        self.seen.push_back((c.nonce.clone(), now_ms));
        Ok(StartRequest { game_id: c.id, nonce: c.nonce })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NOW: i64 = 1_800_000_000_000;

    fn cmd(nonce: &str, at: i64) -> Vec<u8> {
        serde_json::to_vec(&json!({ "t": "start", "id": "steam:400", "to": "pc", "at": at, "nonce": nonce })).unwrap()
    }
    fn nonce(n: usize) -> String {
        format!("nonce-{n:0>20}")
    }

    #[test]
    fn only_own_approved_devices_are_heard() {
        let (pc, web, other) = (KeyPair::generate().unwrap(), KeyPair::generate().unwrap(), KeyPair::generate().unwrap());
        let dev = |id: &str, k: &KeyPair| Device { id: id.into(), public_key: k.public_b64(), label: String::new() };
        let own = vec![(dev("web", &web), true), (dev("new", &other), false)];
        let blob = crypto::seal(&cmd(&nonce(1), NOW), &web, &pc.public_b64()).unwrap();
        assert!(open_from_own(&blob, &pc, "web", &own).is_ok());
        assert_eq!(open_from_own(&blob, &pc, "stranger", &own), Err(Refusal::NotOwnDevice));
        assert_eq!(open_from_own(&blob, &pc, "new", &own), Err(Refusal::NotOwnDevice), "waiting for approval");
        // a stranger's key, claiming to be the approved browser
        let forged = crypto::seal(&cmd(&nonce(2), NOW), &other, &pc.public_b64()).unwrap();
        assert_eq!(open_from_own(&forged, &pc, "web", &own), Err(Refusal::Unreadable));
    }

    #[test]
    fn nothing_but_a_start_command() {
        let mut g = CommandGuard::default();
        let base = json!({ "t": "start", "id": "x", "to": "pc", "at": NOW, "nonce": nonce(1) });
        for (key, value) in [("path", json!("C:\\evil.exe")), ("args", json!(["-x"])), ("url", json!("http://x")), ("cmd", json!("del"))] {
            let mut c = base.clone();
            c[key] = value;
            assert_eq!(g.check(&serde_json::to_vec(&c).unwrap(), "pc", NOW), Err(Refusal::NotStart), "{key}");
        }
        for (key, value) in [("t", json!("shutdown")), ("id", json!("")), ("id", json!("a\nb")), ("id", json!(["x"])), ("nonce", json!("short"))] {
            let mut c = base.clone();
            c[key] = value;
            assert_eq!(g.check(&serde_json::to_vec(&c).unwrap(), "pc", NOW), Err(Refusal::NotStart), "{c}");
        }
        assert_eq!(g.check(b"start x", "pc", NOW), Err(Refusal::NotStart));
    }

    #[test]
    fn wrong_target_old_replayed_or_too_many() {
        let mut g = CommandGuard::default();
        assert_eq!(g.check(&cmd(&nonce(1), NOW), "another-pc", NOW), Err(Refusal::WrongDevice));
        assert_eq!(g.check(&cmd(&nonce(1), NOW - 61_000), "pc", NOW), Err(Refusal::Expired));
        assert_eq!(g.check(&cmd(&nonce(1), NOW + 61_000), "pc", NOW), Err(Refusal::Expired));
        assert_eq!(g.check(&cmd(&nonce(1), NOW - 59_000), "pc", NOW).unwrap().game_id, "steam:400");
        assert_eq!(g.check(&cmd(&nonce(1), NOW), "pc", NOW + 1000), Err(Refusal::Replay));
        for n in 2..=PER_MINUTE {
            assert!(g.check(&cmd(&nonce(n), NOW), "pc", NOW).is_ok());
        }
        assert_eq!(g.check(&cmd(&nonce(9), NOW), "pc", NOW), Err(Refusal::TooMany));
        assert!(g.check(&cmd(&nonce(9), NOW + 61_000), "pc", NOW + 61_000).is_ok());
        // the memory survives a restart
        let mut back: CommandGuard = serde_json::from_str(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(back.check(&cmd(&nonce(9), NOW + 61_000), "pc", NOW + 62_000), Err(Refusal::Replay));
    }
}
