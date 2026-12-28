//! "My PC", trophies for friends, mute and block. Everything about games is sealed here, per device,
//! before it leaves; the server only stores and passes on what it cannot read.

use crate::crypto;
use crate::error::{Error, Result};
use crate::model::{Mute, User};
use crate::remote::{self, Refusal};
use crate::Client;
use serde::Deserialize;
use serde_json::{json, Value};

/// The server's limits for one sealed copy, in characters.
const MAX_SNAPSHOT: usize = 128 * 1024;
const MAX_TROPHIES: usize = 12 * 1024;
const MAX_TROPHY_LIST: usize = 48 * 1024;

#[derive(Deserialize)]
struct Blocked {
    blocked: Vec<User>,
}

#[derive(Deserialize)]
struct Shared {
    trophies: Vec<SharedCopy>,
}

#[derive(Deserialize)]
struct SharedCopy {
    device: String,
    blob: String,
}

#[derive(Deserialize)]
struct Mutes {
    mutes: Vec<Mute>,
}

impl Client {
    fn copies(&self, value: &Value, devices: &[(String, String)], max: usize) -> Result<Vec<Value>> {
        let plain = serde_json::to_vec(value).map_err(|_| Error::Protocol)?;
        devices
            .iter()
            .map(|(id, public)| {
                let blob = crypto::seal(&plain, self.key(), public)?;
                if blob.len() > max {
                    return Err(Error::BadMessage);
                }
                Ok(json!({ "device": id, "blob": blob }))
            })
            .collect()
    }

    /// Seals the PC's picture of itself for the person's other approved devices. Returns how many there are.
    pub fn publish_pc(&self, snapshot: &Value) -> Result<usize> {
        self.me()?;
        let to: Vec<(String, String)> = self.own_devices().into_iter().filter(|(d, ok)| *ok && d.id != self.device_id()).map(|(d, _)| (d.id, d.public_key)).take(5).collect();
        if to.is_empty() {
            return Ok(0);
        }
        let copies = self.copies(snapshot, &to, MAX_SNAPSHOT)?;
        self.send("PUT", "/api/pc/snapshot", Some(&json!({ "copies": copies })))?;
        Ok(to.len())
    }

    pub fn unpublish_pc(&self) -> Result<()> {
        self.send("DELETE", "/api/pc/snapshot", None)
    }

    /// Opens a command; the sender's key comes from this person's own approved devices only.
    pub fn open_command(&self, from_device: &str, blob: &str) -> std::result::Result<Vec<u8>, Refusal> {
        if !self.own_devices().iter().any(|(d, _)| d.id == from_device) {
            let _ = self.me();
        }
        remote::open_from_own(blob, self.key(), from_device, &self.own_devices())
    }

    /// Answers the device that asked.
    pub fn send_result(&self, to_device: &str, nonce: &str, status: &str) -> Result<()> {
        let public = self.own_devices().into_iter().find(|(d, ok)| *ok && d.id == to_device).map(|(d, _)| d.public_key).ok_or(Error::Protocol)?;
        let blob = crypto::seal(&serde_json::to_vec(&json!({ "t": "result", "nonce": nonce, "status": status })).map_err(|_| Error::Protocol)?, self.key(), &public)?;
        self.send("POST", "/api/pc/result", Some(&json!({ "to": to_device, "blob": blob })))
    }

    /// Seals the chosen achievements for every device of every friend (never for a blocked one). With no
    /// friends left, what was shared before is removed.
    pub fn publish_trophies(&self, trophies: &Value) -> Result<()> {
        let friends = self.friends()?;
        let to: Vec<(String, String)> = friends.friends.iter().filter(|f| !f.blocked).flat_map(|f| &f.devices).map(|d| (d.id.clone(), d.public_key.clone())).take(200).collect();
        if to.is_empty() {
            return self.clear_trophies();
        }
        let copies = self.copies(trophies, &to, MAX_TROPHIES)?;
        self.send("PUT", "/api/trophies", Some(&json!({ "copies": copies })))
    }

    pub fn clear_trophies(&self) -> Result<()> {
        self.send("DELETE", "/api/trophies", None)
    }

    /// Seals the own earned achievements for this person's other devices, where the website offers them
    /// as favourites to choose from.
    pub fn publish_trophy_list(&self, list: &Value) -> Result<()> {
        self.me()?;
        let to: Vec<(String, String)> = self.own_devices().into_iter().filter(|(d, ok)| *ok && d.id != self.device_id()).map(|(d, _)| (d.id, d.public_key)).take(5).collect();
        if to.is_empty() {
            return Ok(());
        }
        let copies = self.copies(list, &to, MAX_TROPHY_LIST)?;
        self.send("PUT", "/api/showcase/list", Some(&json!({ "copies": copies })))
    }

    pub fn clear_trophy_list(&self) -> Result<()> {
        self.send("DELETE", "/api/showcase/list", None)
    }

    /// Takes the chosen favourites off the profile.
    pub fn clear_showcase(&self) -> Result<()> {
        self.send("DELETE", "/api/showcase", None)
    }

    /// What this friend shares, or `None` when they chose not to (or nothing can be opened here).
    pub fn friend_trophies(&self, friend_id: &str) -> Result<Option<Value>> {
        let shared: Shared = self.fetch("GET", &format!("/api/trophies/{}", crate::client::checked(friend_id)?))?;
        if !shared.trophies.is_empty() {
            self.friends()?;
        }
        let devices = self.friend_device_list(friend_id);
        Ok(shared.trophies.iter().find_map(|x| {
            let public = &devices.iter().find(|d| d.id == x.device)?.public_key;
            let plain = crypto::open(&x.blob, self.key(), public).ok()?;
            serde_json::from_slice::<Value>(&plain).ok().filter(|v| v["t"] == "trophies")
        }))
    }

    pub fn blocked(&self) -> Result<Vec<User>> {
        Ok(self.fetch::<Blocked>("GET", "/api/blocks")?.blocked)
    }

    pub fn set_blocked(&self, user_id: &str, on: bool) -> Result<()> {
        if on {
            self.send("POST", "/api/blocks", Some(&json!({ "userId": user_id })))
        } else {
            self.send("DELETE", &format!("/api/blocks/{}", crate::client::checked(user_id)?), None)
        }
    }

    pub fn mutes(&self) -> Result<Vec<Mute>> {
        Ok(self.fetch::<Mutes>("GET", "/api/mutes")?.mutes)
    }

    /// `hours`: 1, 8, 0 for "until I turn it on", `None` to hear it again.
    pub fn set_mute(&self, conv: &str, hours: Option<u8>) -> Result<()> {
        self.send("PUT", "/api/mutes", Some(&json!({ "conv": conv, "hours": hours })))
    }
}
