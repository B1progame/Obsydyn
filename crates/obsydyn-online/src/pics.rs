//! Game pictures for the person's own devices. Many small pictures travel in one pack; a pack is sealed once
//! with a random key of its own, and the list of packs and keys is sealed for each device the usual way.
//! The server sees sealed bytes and their sizes, nothing else.

use crate::crypto;
use crate::error::{Error, Result};
use crate::Client;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::XChaCha20Poly1305;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

/// What a pack is filled up to, what the server takes, and what one PC may keep there.
pub const PACK_TARGET: usize = 180 * 1024;
pub const PACK_MAX: usize = 256 * 1024;
pub const TOTAL_MAX: usize = 3 * 1024 * 1024;
pub const GAMES_MAX: usize = 400;
const PACKS_MAX: usize = 30;
const AAD: &[u8] = b"obsydyn-online/v1/pics";
/// nonce and tag around the sealed part, plus the length field
const AROUND: usize = 24 + 16 + 4;

/// One picture: the library id and title of the game, and a small JPEG.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Pic {
    pub id: String,
    pub title: String,
    pub jpeg: Vec<u8>,
}

impl Pic {
    /// Changes when the picture or the name changes.
    pub fn hash(&self) -> String {
        let mut h = Sha256::new();
        h.update((self.title.len() as u32).to_le_bytes());
        h.update(self.title.as_bytes());
        h.update(&self.jpeg);
        crypto::b64url(&h.finalize()[..12])
    }
    fn size(&self) -> usize {
        // its line in the pack's table of contents included
        self.jpeg.len() + self.id.len() + self.title.len() + 24
    }
}

/// A pack that is on the server: its name, its key, and which pictures are in it.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct Pack {
    pub id: String,
    pub k: String,
    /// (game id, picture hash)
    pub items: Vec<(String, String)>,
    pub size: usize,
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// `[u32 length][[id, title, length]...][pictures]`, sealed: `nonce || ciphertext`.
pub fn seal_pack(pics: &[Pic]) -> Result<(Pack, Vec<u8>)> {
    let head: Vec<Value> = pics.iter().map(|p| json!([p.id, p.title, p.jpeg.len()])).collect();
    let head = serde_json::to_vec(&head).map_err(|_| Error::Protocol)?;
    let mut plain = (head.len() as u32).to_le_bytes().to_vec();
    plain.extend_from_slice(&head);
    for p in pics {
        plain.extend_from_slice(&p.jpeg);
    }
    let key = crypto::random::<32>()?;
    let nonce = crypto::random::<24>()?;
    let cipher = XChaCha20Poly1305::new_from_slice(&key).map_err(|_| Error::Crypto)?;
    let sealed = cipher.encrypt(&nonce.into(), Payload { msg: &plain, aad: AAD }).map_err(|_| Error::Crypto)?;
    let mut out = nonce.to_vec();
    out.extend_from_slice(&sealed);
    if out.len() > PACK_MAX {
        return Err(Error::BadMessage);
    }
    let pack = Pack { id: hex(&Sha256::digest(&out)), k: crypto::b64url(&key), items: pics.iter().map(|p| (p.id.clone(), p.hash())).collect(), size: out.len() };
    Ok((pack, out))
}

/// The other direction (the website does the same in pics.ts).
pub fn open_pack(bytes: &[u8], k: &str) -> Result<Vec<Pic>> {
    if bytes.len() < AROUND || bytes.len() > PACK_MAX {
        return Err(Error::Crypto);
    }
    let cipher = XChaCha20Poly1305::new_from_slice(&crypto::from_b64url(k)?).map_err(|_| Error::Crypto)?;
    let nonce: [u8; 24] = bytes[..24].try_into().map_err(|_| Error::Crypto)?;
    let plain = cipher.decrypt(&nonce.into(), Payload { msg: &bytes[24..], aad: AAD }).map_err(|_| Error::Crypto)?;
    let len = u32::from_le_bytes(plain.get(..4).ok_or(Error::Protocol)?.try_into().map_err(|_| Error::Protocol)?) as usize;
    let head: Vec<(String, String, usize)> = serde_json::from_slice(plain.get(4..4 + len).ok_or(Error::Protocol)?).map_err(|_| Error::Protocol)?;
    let mut at = 4 + len;
    head.into_iter()
        .map(|(id, title, n)| {
            let jpeg = plain.get(at..at.checked_add(n).ok_or(Error::Protocol)?).ok_or(Error::Protocol)?.to_vec();
            at += n;
            Ok(Pic { id, title, jpeg })
        })
        .collect()
}

/// Keeps the pictures the server's limits allow, in the order given (put what matters most first).
pub fn within_limits(pics: Vec<Pic>) -> Vec<Pic> {
    let mut total = 0;
    pics.into_iter()
        .filter(|p| p.size() + AROUND <= PACK_TARGET)
        .take(GAMES_MAX)
        .take_while(|p| {
            total += p.size();
            total + PACKS_MAX * AROUND <= TOTAL_MAX
        })
        .collect()
}

/// What to do so that the server holds exactly `pics`: the packs that stay, and the new ones to fill.
/// A pack stays when all it holds is still wanted unchanged, so one new game costs one small upload.
pub fn plan<'a>(old: &[Pack], pics: &'a [Pic]) -> (Vec<Pack>, Vec<Vec<&'a Pic>>) {
    let wanted: HashMap<&str, String> = pics.iter().map(|p| (p.id.as_str(), p.hash())).collect();
    let mut keep: Vec<Pack> = old.iter().filter(|k| !k.items.is_empty() && k.items.iter().all(|(id, h)| wanted.get(id.as_str()) == Some(h))).cloned().collect();
    // many small left-overs are folded back together
    let small = keep.iter().filter(|k| k.size < PACK_TARGET / 3).count();
    if small > 3 || keep.len() > PACKS_MAX / 2 {
        keep.retain(|k| k.size >= PACK_TARGET / 3);
    }
    let have: HashSet<&str> = keep.iter().flat_map(|k| k.items.iter().map(|(id, _)| id.as_str())).collect();
    let mut fresh: Vec<Vec<&Pic>> = Vec::new();
    let mut used = PACK_TARGET;
    for p in pics.iter().filter(|p| !have.contains(p.id.as_str())) {
        if used + p.size() > PACK_TARGET {
            fresh.push(Vec::new());
            used = AROUND;
        }
        used += p.size();
        if let Some(last) = fresh.last_mut() {
            last.push(p);
        }
    }
    (keep, fresh)
}

#[derive(Deserialize)]
struct Have {
    packs: Vec<String>,
    devices: Vec<String>,
}

impl Client {
    /// The person's other approved devices, as last asked of the server.
    pub fn pic_devices(&self) -> Vec<String> {
        let mut ids: Vec<String> = self.own_devices().into_iter().filter(|(d, ok)| *ok && d.id != self.device_id()).map(|(d, _)| d.id).take(5).collect();
        ids.sort();
        ids
    }

    /// What the server holds of this PC's pictures: pack names, and the devices that have the list.
    pub fn pics_on_server(&self) -> Result<(Vec<String>, Vec<String>)> {
        let h: Have = self.call_as("GET", "/api/pc/pics/mine")?;
        Ok((h.packs, h.devices))
    }

    pub fn upload_pic_pack(&self, pack: &Pack, bytes: &[u8]) -> Result<()> {
        if pack.id.len() != 64 || !pack.id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(Error::Protocol);
        }
        self.send_bytes("PUT", &format!("/api/pc/pics/pack/{}", pack.id), bytes)
    }

    /// Seals the list of packs for the other devices; the server drops every pack that is not on it.
    pub fn publish_pic_index(&self, packs: &[Pack]) -> Result<Vec<String>> {
        let list: Vec<Value> = packs.iter().map(|p| json!({ "id": p.id, "k": p.k })).collect();
        let plain = serde_json::to_vec(&json!({ "t": "pics", "v": 1, "packs": list })).map_err(|_| Error::Protocol)?;
        let public: HashMap<String, String> = self.own_devices().into_iter().map(|(d, _)| (d.id, d.public_key)).collect();
        let to = self.pic_devices();
        if to.is_empty() {
            return Ok(to);
        }
        let copies = to
            .iter()
            .map(|id| Ok(json!({ "device": id, "blob": crypto::seal(&plain, self.key(), public.get(id).ok_or(Error::Protocol)?)? })))
            .collect::<Result<Vec<_>>>()?;
        let ids: Vec<&str> = packs.iter().map(|p| p.id.as_str()).collect();
        self.send("PUT", "/api/pc/pics", Some(&json!({ "packs": ids, "copies": copies })))?;
        Ok(to)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pic(i: usize, size: usize) -> Pic {
        Pic { id: format!("native:{i}"), title: format!("Game {i}"), jpeg: vec![(i % 251) as u8; size] }
    }

    #[test]
    fn a_pack_opens_with_its_key_only_and_is_never_the_same_twice() {
        let pics = vec![pic(1, 500), pic(2, 700)];
        let (a, bytes) = seal_pack(&pics).unwrap();
        let (b, _) = seal_pack(&pics).unwrap();
        assert_eq!(open_pack(&bytes, &a.k).unwrap(), pics);
        assert_ne!(a.k, b.k);
        assert_ne!(a.id, b.id);
        assert!(open_pack(&bytes, &b.k).is_err());
        let mut bent = bytes.clone();
        bent[40] ^= 1;
        assert!(open_pack(&bent, &a.k).is_err());
        assert!(!bytes.windows(6).any(|w| w == b"Game 1"), "the names are sealed too");
    }

    #[test]
    fn only_what_changed_is_packed_again() {
        let pics: Vec<Pic> = (0..100).map(|i| pic(i, 6000)).collect();
        let (keep, fresh) = plan(&[], &pics);
        assert!(keep.is_empty() && fresh.len() >= 3 && fresh.len() <= 5);
        let packs: Vec<Pack> = fresh.iter().map(|g| seal_pack(&g.iter().map(|p| (*p).clone()).collect::<Vec<_>>()).unwrap().0).collect();
        assert!(packs.iter().all(|p| p.size <= PACK_MAX));
        let (keep, fresh) = plan(&packs, &pics);
        assert_eq!((keep.len(), fresh.len()), (packs.len(), 0));
        let mut changed = pics.clone();
        changed[0].jpeg[0] ^= 1;
        let (keep, fresh) = plan(&packs, &changed);
        assert_eq!((keep.len(), fresh.len()), (packs.len() - 1, 1));
        // a game that is gone (uninstalled, no longer shared) takes its pack with it
        let (keep, fresh) = plan(&packs, &pics[1..]);
        assert_eq!(keep.len(), packs.len() - 1);
        assert!(fresh.iter().flatten().all(|p| p.id != "native:0"));
    }

    #[test]
    fn the_limits_hold() {
        let many: Vec<Pic> = (0..600).map(|i| pic(i, 100)).collect();
        assert_eq!(within_limits(many).len(), GAMES_MAX);
        let heavy: Vec<Pic> = (0..400).map(|i| pic(i, 20_000)).collect();
        let kept = within_limits(heavy);
        let (_, fresh) = plan(&[], &kept);
        assert!(fresh.len() <= PACKS_MAX);
        let total: usize = fresh.iter().map(|g| seal_pack(&g.iter().map(|p| (*p).clone()).collect::<Vec<_>>()).unwrap().0.size).sum();
        assert!(total <= TOTAL_MAX);
        assert!(within_limits(vec![pic(1, 300 * 1024)]).is_empty());
    }
}
