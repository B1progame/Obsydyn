//! Byte-compatible port of `online/web/src/lib/crypto.ts` (Box v1, fingerprints, checks).

use crate::{Error, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use base64::Engine;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::XChaCha20Poly1305;
use hkdf::Hkdf;
use sha2::{Digest, Sha256, Sha512};
use x25519_dalek::{PublicKey, StaticSecret};
use zeroize::Zeroizing;

const VERSION: u8 = 1;
const INFO: &[u8] = b"obsydyn-online/v1/box";
const HEADER: usize = 1 + 32 + 24;

pub fn b64url(bytes: &[u8]) -> String {
    B64.encode(bytes)
}

pub fn from_b64url(s: &str) -> Result<Vec<u8>> {
    B64.decode(s.trim_end_matches('=')).map_err(|_| Error::Crypto)
}

fn public_from(s: &str) -> Result<[u8; 32]> {
    from_b64url(s)?.try_into().map_err(|_| Error::Crypto)
}

pub(crate) fn random<const N: usize>() -> Result<[u8; N]> {
    let mut out = [0u8; N];
    getrandom::getrandom(&mut out).map_err(|_| Error::Crypto)?;
    Ok(out)
}

/// An X25519 key pair. The private half is wiped on drop and never printed.
#[derive(Clone)]
pub struct KeyPair {
    secret: StaticSecret,
    public: [u8; 32],
}

impl std::fmt::Debug for KeyPair {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "KeyPair({})", self.public_b64())
    }
}

impl KeyPair {
    pub fn generate() -> Result<KeyPair> {
        Ok(Self::from_private(*Zeroizing::new(random::<32>()?)))
    }
    pub fn from_private(private: [u8; 32]) -> KeyPair {
        let secret = StaticSecret::from(private);
        let public = PublicKey::from(&secret).to_bytes();
        KeyPair { secret, public }
    }
    pub(crate) fn private_bytes(&self) -> Zeroizing<[u8; 32]> {
        Zeroizing::new(self.secret.to_bytes())
    }
    pub fn public_b64(&self) -> String {
        b64url(&self.public)
    }
    fn agree(&self, other: &[u8; 32]) -> Result<Zeroizing<[u8; 32]>> {
        let shared = self.secret.diffie_hellman(&PublicKey::from(*other));
        // the web library refuses low-order points the same way
        if !shared.was_contributory() {
            return Err(Error::Crypto);
        }
        Ok(Zeroizing::new(shared.to_bytes()))
    }
}

fn cipher(eph: &[u8; 32], dh_eph: &[u8; 32], dh_static: &[u8; 32], sender: &[u8; 32], rcpt: &[u8; 32]) -> Result<XChaCha20Poly1305> {
    let mut ikm = Zeroizing::new([0u8; 64]);
    ikm[..32].copy_from_slice(dh_eph);
    ikm[32..].copy_from_slice(dh_static);
    let mut salt = [0u8; 96];
    salt[..32].copy_from_slice(eph);
    salt[32..64].copy_from_slice(sender);
    salt[64..].copy_from_slice(rcpt);
    let mut key = Zeroizing::new([0u8; 32]);
    Hkdf::<Sha256>::new(Some(&salt), &ikm[..]).expand(INFO, &mut key[..]).map_err(|_| Error::Crypto)?;
    XChaCha20Poly1305::new_from_slice(&key[..]).map_err(|_| Error::Crypto)
}

/// Seals `plaintext` from `sender` for the device with public key `recipient`.
pub fn seal(plaintext: &[u8], sender: &KeyPair, recipient: &str) -> Result<String> {
    seal_with(plaintext, sender, recipient, &KeyPair::generate()?, random::<24>()?)
}

fn seal_with(plaintext: &[u8], sender: &KeyPair, recipient: &str, eph: &KeyPair, nonce: [u8; 24]) -> Result<String> {
    let rcpt = public_from(recipient)?;
    let c = cipher(&eph.public, &*eph.agree(&rcpt)?, &*sender.agree(&rcpt)?, &sender.public, &rcpt)?;
    let len = u32::try_from(plaintext.len()).map_err(|_| Error::BadMessage)?;
    let mut padded = Zeroizing::new(vec![0u8; (plaintext.len() + 4).div_ceil(64) * 64]);
    padded[..4].copy_from_slice(&len.to_be_bytes());
    padded[4..4 + plaintext.len()].copy_from_slice(plaintext);
    let ct = c.encrypt(&nonce.into(), padded.as_slice()).map_err(|_| Error::Crypto)?;
    let mut out = Vec::with_capacity(HEADER + ct.len());
    out.push(VERSION);
    out.extend_from_slice(&eph.public);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&ct);
    Ok(b64url(&out))
}

/// Opens a box addressed to `me`. Fails unless it was sealed by the owner of `sender`.
pub fn open(blob: &str, me: &KeyPair, sender: &str) -> Result<Vec<u8>> {
    let raw = from_b64url(blob)?;
    if raw.len() < HEADER + 16 || raw[0] != VERSION {
        return Err(Error::Crypto);
    }
    let sender = public_from(sender)?;
    let eph: [u8; 32] = raw[1..33].try_into().map_err(|_| Error::Crypto)?;
    let nonce: [u8; 24] = raw[33..HEADER].try_into().map_err(|_| Error::Crypto)?;
    let c = cipher(&eph, &*me.agree(&eph)?, &*me.agree(&sender)?, &sender, &me.public)?;
    let padded = Zeroizing::new(c.decrypt(&nonce.into(), &raw[HEADER..]).map_err(|_| Error::Crypto)?);
    let n = u32::from_be_bytes(padded.get(..4).and_then(|b| b.try_into().ok()).ok_or(Error::Crypto)?) as usize;
    if n > padded.len() - 4 {
        return Err(Error::Crypto);
    }
    Ok(padded[4..4 + n].to_vec())
}

fn fingerprint(pubs: &[&str]) -> [u8; 64] {
    let mut sorted = pubs.to_vec();
    sorted.sort_unstable();
    Sha512::digest(format!("obsydyn-fp-v1|{}", sorted.join("|"))).into()
}

/// 60 digits in 12 groups of 5, the same on both sides.
pub fn safety_number(mine: &[&str], theirs: &[&str]) -> String {
    let (a, b) = (fingerprint(mine), fingerprint(theirs));
    // ordered by their base64url text, as the website does
    let (x, y) = if b64url(&a) < b64url(&b) { (a, b) } else { (b, a) };
    let mut h = Sha512::new().chain_update(x).chain_update(y).finalize();
    for _ in 0..1000 {
        h = Sha512::digest(h);
    }
    (0..12)
        .map(|i| {
            let n = h[i * 5..i * 5 + 5].iter().fold(0u64, |n, b| (n << 8) | u64::from(*b));
            format!("{:05}", n % 100_000)
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Twelve digits ("123 456 789 012") the app and the website both show while linking. The first six are what
/// older versions show; six alone were too few, a matching key is found by trying about a million.
pub fn short_check(public_key: &str) -> Result<String> {
    let h = Sha256::digest(from_b64url(public_key)?);
    let six = |i: usize| u32::from_be_bytes([h[i], h[i + 1], h[i + 2], h[i + 3]]) % 1_000_000;
    let s = format!("{:06}{:06}", six(0), six(4));
    Ok(format!("{} {} {} {}", &s[..3], &s[3..6], &s[6..9], &s[9..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Vectors {
        boxes: Vec<BoxVector>,
        safety: Vec<SafetyVector>,
        checks: Vec<CheckVector>,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct BoxVector {
        sender_priv: String,
        sender_pub: String,
        rcpt_priv: String,
        rcpt_pub: String,
        eph_priv: String,
        nonce: String,
        plaintext: String,
        blob: String,
    }
    #[derive(serde::Deserialize)]
    struct SafetyVector {
        mine: Vec<String>,
        theirs: Vec<String>,
        number: String,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct CheckVector {
        key: String,
        check: String,
    }

    fn pair(private: &str) -> KeyPair {
        KeyPair::from_private(public_from(private).unwrap())
    }

    fn vectors() -> Vectors {
        serde_json::from_str(include_str!("../tests/web-vectors.json")).unwrap()
    }

    /// The vectors come from the website's own crypto.ts (tests/gen-vectors.mjs).
    #[test]
    fn same_bytes_as_the_website() {
        let v = vectors();
        assert!(v.boxes.len() >= 5);
        for b in v.boxes {
            let (s, r) = (pair(&b.sender_priv), pair(&b.rcpt_priv));
            assert_eq!(s.public_b64(), b.sender_pub);
            assert_eq!(r.public_b64(), b.rcpt_pub);
            // web seals, we open
            assert_eq!(open(&b.blob, &r, &b.sender_pub).unwrap(), b.plaintext.as_bytes());
            // with the same randomness we produce exactly the web's bytes, so the web opens ours
            let nonce: [u8; 24] = from_b64url(&b.nonce).unwrap().try_into().unwrap();
            assert_eq!(seal_with(b.plaintext.as_bytes(), &s, &b.rcpt_pub, &pair(&b.eph_priv), nonce).unwrap(), b.blob);
        }
    }

    #[test]
    fn safety_numbers_and_short_checks_match() {
        let v = vectors();
        for s in v.safety {
            let mine: Vec<&str> = s.mine.iter().map(String::as_str).collect();
            let theirs: Vec<&str> = s.theirs.iter().map(String::as_str).collect();
            assert_eq!(safety_number(&mine, &theirs), s.number);
            assert_eq!(safety_number(&theirs, &mine), s.number);
        }
        for c in v.checks {
            assert_eq!(short_check(&c.key).unwrap(), c.check);
        }
    }

    #[test]
    fn tampering_and_garbage_are_errors() {
        let (a, b, c) = (KeyPair::generate().unwrap(), KeyPair::generate().unwrap(), KeyPair::generate().unwrap());
        let blob = seal(b"hi", &a, &b.public_b64()).unwrap();
        assert_eq!(open(&blob, &b, &a.public_b64()).unwrap(), b"hi");
        assert!(open(&blob, &b, &c.public_b64()).is_err(), "wrong sender");
        assert!(open(&blob, &c, &a.public_b64()).is_err(), "wrong recipient");
        let mut raw = from_b64url(&blob).unwrap();
        for i in [0, 1, 40, raw.len() - 1] {
            raw[i] ^= 1;
            assert!(open(&b64url(&raw), &b, &a.public_b64()).is_err(), "byte {i}");
            raw[i] ^= 1;
        }
        for junk in ["", "A", "!!!!", &blob[..40], &b64url(&[1u8; 73]), &b64url(&[0u8; 200])] {
            assert!(open(junk, &b, &a.public_b64()).is_err());
        }
        assert!(seal(b"x", &a, "short").is_err());
        assert!(seal(b"x", &a, &b64url(&[0u8; 32])).is_err(), "low-order key");
        assert!(!format!("{a:?}").contains(&b64url(&a.private_bytes()[..])));
    }
}
