//! The HomeKit Accessory Protocol (HAP) over IP, the parts a bridge needs, with no app code in it:
//! TLV8, SRP-6a (3072-bit group, SHA-512), pair-setup, pair-verify, the encrypted session framing,
//! the HTTP/1.1 requests of a paired controller, event messages, the setup code and its QR payload.
//!
//! Only audited crates do the cryptography (ed25519-dalek, x25519-dalek, chacha20poly1305, hkdf, sha2).
//! The one hand-written piece is SRP on top of num-bigint; it is checked against the RFC 5054 test
//! vector in the tests. num-bigint is not constant time: that is acceptable for a pairing that needs
//! physical access to the code and happens on a home network, but it is the reason the attempt counter exists.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::ChaCha20Poly1305;
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use hkdf::Hkdf;
use num_bigint::BigUint;
use serde_json::{json, Value};
use sha2::{Digest, Sha512};
use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub fn rand_bytes<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    getrandom::getrandom(&mut b).expect("the system random number generator");
    b
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 || !s.is_ascii() { return None }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok()).collect()
}

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

// ---------------------------------------------------------------- TLV8

pub mod tlv {
    pub const METHOD: u8 = 0;
    pub const IDENTIFIER: u8 = 1;
    pub const SALT: u8 = 2;
    pub const PUBLIC_KEY: u8 = 3;
    pub const PROOF: u8 = 4;
    pub const ENCRYPTED: u8 = 5;
    pub const STATE: u8 = 6;
    pub const ERROR: u8 = 7;
    pub const SIGNATURE: u8 = 10;
    pub const PERMISSIONS: u8 = 11;
    pub const SEPARATOR: u8 = 0xFF;

    pub const ERR_UNKNOWN: u8 = 1;
    pub const ERR_AUTH: u8 = 2;
    pub const ERR_MAX_PEERS: u8 = 4;
    pub const ERR_MAX_TRIES: u8 = 5;
    pub const ERR_UNAVAILABLE: u8 = 6;
    pub const ERR_BUSY: u8 = 7;

    /// Items of (type, value). A value longer than 255 bytes is written as consecutive fragments.
    pub fn encode(items: &[(u8, &[u8])]) -> Vec<u8> {
        let mut out = Vec::new();
        for (t, v) in items {
            if v.is_empty() { out.push(*t); out.push(0); continue }
            for chunk in v.chunks(255) {
                out.push(*t);
                out.push(chunk.len() as u8);
                out.extend_from_slice(chunk);
            }
        }
        out
    }

    /// Items in order; the fragments of one long value are joined. `None` for cut-off data.
    pub fn decode(b: &[u8]) -> Option<Vec<(u8, Vec<u8>)>> {
        let mut items: Vec<(u8, Vec<u8>)> = Vec::new();
        let (mut i, mut last_full) = (0, false);
        while i < b.len() {
            let (t, l) = (*b.get(i)?, *b.get(i + 1)? as usize);
            let v = b.get(i + 2..i + 2 + l)?;
            i += 2 + l;
            match items.last_mut() {
                Some((lt, lv)) if *lt == t && last_full && t != SEPARATOR => lv.extend_from_slice(v),
                _ => items.push((t, v.to_vec())),
            }
            last_full = l == 255;
        }
        Some(items)
    }

    pub fn get(items: &[(u8, Vec<u8>)], t: u8) -> Option<&[u8]> {
        items.iter().find(|(k, _)| *k == t).map(|(_, v)| v.as_slice())
    }

    pub fn state(items: &[(u8, Vec<u8>)]) -> Option<u8> {
        get(items, STATE).and_then(|v| v.first().copied())
    }

    pub fn error(state: u8, code: u8) -> Vec<u8> {
        encode(&[(STATE, &[state]), (ERROR, &[code])])
    }
}

// ---------------------------------------------------------------- SRP-6a

pub type HashFn = fn(&[&[u8]]) -> Vec<u8>;

pub fn sha512(parts: &[&[u8]]) -> Vec<u8> {
    let mut h = Sha512::new();
    for p in parts { h.update(p) }
    h.finalize().to_vec()
}

#[derive(Clone)]
pub struct Group {
    pub n: BigUint,
    pub g: BigUint,
}

/// The 3072-bit group of RFC 5054 that HomeKit uses (generator 5).
pub fn group3072() -> Group {
    Group { n: BigUint::parse_bytes(crate::hapnum::N3072_HEX.as_bytes(), 16).expect("group"), g: BigUint::from(5u8) }
}

fn pad(x: &BigUint, len: usize) -> Vec<u8> {
    let b = x.to_bytes_be();
    if b.len() >= len { return b }
    let mut v = vec![0u8; len - b.len()];
    v.extend(b);
    v
}

fn nlen(grp: &Group) -> usize {
    grp.n.to_bytes_be().len()
}

/// k = H(N | PAD(g))
pub fn srp_k(grp: &Group, h: HashFn) -> BigUint {
    BigUint::from_bytes_be(&h(&[&grp.n.to_bytes_be(), &pad(&grp.g, nlen(grp))]))
}

/// x = H(s | H(I ":" P))
pub fn srp_x(h: HashFn, salt: &[u8], user: &[u8], pass: &[u8]) -> BigUint {
    let inner = h(&[user, b":", pass]);
    BigUint::from_bytes_be(&h(&[salt, &inner]))
}

/// v = g^x mod N
pub fn srp_verifier(grp: &Group, x: &BigUint) -> BigUint {
    grp.g.modpow(x, &grp.n)
}

/// M1 = H(H(N) xor H(g) | H(I) | s | A | B | K), A and B padded to the length of N.
fn srp_m1(grp: &Group, h: HashFn, user: &[u8], salt: &[u8], a: &[u8], b: &[u8], key: &[u8]) -> Vec<u8> {
    let hn = h(&[&grp.n.to_bytes_be()]);
    let hg = h(&[&grp.g.to_bytes_be()]);
    let x: Vec<u8> = hn.iter().zip(&hg).map(|(p, q)| p ^ q).collect();
    h(&[&x, &h(&[user]), salt, a, b, key])
}

pub struct SrpServer {
    grp: Group,
    h: HashFn,
    user: Vec<u8>,
    salt: Vec<u8>,
    v: BigUint,
    b: BigUint,
    big_b: BigUint,
    key: Option<Vec<u8>>,
}

impl SrpServer {
    pub fn new(grp: Group, h: HashFn, user: &[u8], pass: &[u8], salt: Vec<u8>, b_priv: &[u8]) -> Self {
        let x = srp_x(h, &salt, user, pass);
        let v = srp_verifier(&grp, &x);
        let b = BigUint::from_bytes_be(b_priv);
        let k = srp_k(&grp, h);
        let big_b = (&k * &v + grp.g.modpow(&b, &grp.n)) % &grp.n;
        SrpServer { grp, h, user: user.to_vec(), salt, v, b, big_b, key: None }
    }

    /// A server with a fresh private value whose B has no leading zero byte (so every encoding of B agrees).
    pub fn generate(grp: Group, h: HashFn, user: &[u8], pass: &[u8], salt: Vec<u8>) -> Self {
        loop {
            let s = SrpServer::new(grp.clone(), h, user, pass, salt.clone(), &rand_bytes::<32>());
            if s.big_b.to_bytes_be().len() == nlen(&s.grp) { return s }
        }
    }

    pub fn salt(&self) -> &[u8] { &self.salt }
    pub fn public_b(&self) -> Vec<u8> { pad(&self.big_b, nlen(&self.grp)) }
    #[cfg(test)]
    pub fn verifier(&self) -> &BigUint { &self.v }

    /// Checks the controller's proof. On success: the server's proof (M2); the session key is then set.
    /// Two encodings of the proof are accepted, both of which prove the same password:
    /// Apple's own (A and B without leading zero bytes in M1, A padded in M2, K = H(S)) and the one of
    /// fast-srp-hap / aiohomekit (A padded everywhere, K = H(S padded)).
    pub fn check_client(&mut self, a_pub: &[u8], m1: &[u8]) -> Option<Vec<u8>> {
        let n = &self.grp.n;
        let len = nlen(&self.grp);
        if a_pub.len() > len { return None }
        let a = BigUint::from_bytes_be(a_pub);
        if (&a % n) == BigUint::from(0u8) { return None }
        let (a_pad, b_pad) = (pad(&a, len), self.public_b());
        let u = BigUint::from_bytes_be(&(self.h)(&[&a_pad, &b_pad]));
        if u == BigUint::from(0u8) { return None }
        let s = ((&a * self.v.modpow(&u, n)) % n).modpow(&self.b, n);
        let s_min = s.to_bytes_be();
        let (a_min, b_min) = (a.to_bytes_be(), self.big_b.to_bytes_be());
        let variants = [
            (a_min, b_min.clone(), (self.h)(&[&s_min])),
            (a_pad.clone(), b_min, (self.h)(&[&pad(&s, len)])),
        ];
        for (a_m, b_m, key) in variants {
            let want = srp_m1(&self.grp, self.h, &self.user, &self.salt, &a_m, &b_m, &key);
            if ct_eq(&want, m1) {
                let m2 = (self.h)(&[&a_pad, &want, &key]);
                self.key = Some(key);
                return Some(m2);
            }
        }
        None
    }

    pub fn session_key(&self) -> Option<&[u8]> { self.key.as_deref() }
}

/// The controller side. The app never needs it; the tests and the mock controller do.
#[cfg(test)]
pub struct SrpClient {
    grp: Group,
    h: HashFn,
    user: Vec<u8>,
    pass: Vec<u8>,
    a: BigUint,
    big_a: BigUint,
}

#[cfg(test)]
impl SrpClient {
    pub fn new(grp: Group, h: HashFn, user: &[u8], pass: &[u8], a_priv: &[u8]) -> Self {
        let a = BigUint::from_bytes_be(a_priv);
        let big_a = grp.g.modpow(&a, &grp.n);
        SrpClient { grp, h, user: user.to_vec(), pass: pass.to_vec(), a, big_a }
    }

    pub fn public_a(&self) -> Vec<u8> { pad(&self.big_a, nlen(&self.grp)) }

    /// (M1, expected M2, session key) once the salt and B of the server are known, in Apple's encoding.
    pub fn respond(&self, salt: &[u8], b_pub: &[u8]) -> Option<(Vec<u8>, Vec<u8>, Vec<u8>)> {
        let n = &self.grp.n;
        let big_b = BigUint::from_bytes_be(b_pub);
        if (&big_b % n) == BigUint::from(0u8) { return None }
        let (a_pad, b_pad) = (self.public_a(), pad(&big_b, nlen(&self.grp)));
        let u = BigUint::from_bytes_be(&(self.h)(&[&a_pad, &b_pad]));
        let x = srp_x(self.h, salt, &self.user, &self.pass);
        let k = srp_k(&self.grp, self.h);
        let kgx = (&k * self.grp.g.modpow(&x, n)) % n;
        let base = (&big_b + n - kgx) % n;
        let s = base.modpow(&(&self.a + &u * &x), n);
        let key = (self.h)(&[&s.to_bytes_be()]);
        let m1 = srp_m1(&self.grp, self.h, &self.user, salt, &self.big_a.to_bytes_be(), &big_b.to_bytes_be(), &key);
        let m2 = (self.h)(&[&a_pad, &m1, &key]);
        Some((m1, m2, key))
    }
}

// ---------------------------------------------------------------- keys and sealed boxes

pub fn hkdf32(ikm: &[u8], salt: &[u8], info: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    Hkdf::<Sha512>::new(Some(salt), ikm).expand(info, &mut out).expect("32 bytes");
    out
}

fn nonce_of(counter: u64) -> [u8; 12] {
    let mut n = [0u8; 12];
    n[4..].copy_from_slice(&counter.to_le_bytes());
    n
}

/// "PS-Msg05" and the like: four zero bytes, then the eight characters.
fn nonce_text(t: &[u8; 8]) -> [u8; 12] {
    let mut n = [0u8; 12];
    n[4..].copy_from_slice(t);
    n
}

pub fn seal(key: &[u8; 32], nonce: [u8; 12], aad: &[u8], data: &[u8]) -> Vec<u8> {
    let c = ChaCha20Poly1305::new_from_slice(key).expect("32 byte key");
    let n = chacha20poly1305::Nonce::try_from(&nonce[..]).expect("12 byte nonce");
    c.encrypt(&n, Payload { msg: data, aad }).expect("encryption")
}

pub fn open(key: &[u8; 32], nonce: [u8; 12], aad: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    let c = ChaCha20Poly1305::new_from_slice(key).ok()?;
    let n = chacha20poly1305::Nonce::try_from(&nonce[..]).ok()?;
    c.decrypt(&n, Payload { msg: data, aad }).ok()
}

const FRAME_MAX: usize = 1024;

/// Session traffic: 2 length bytes (little endian, also the associated data), the encrypted part, a 16 byte tag.
pub struct FrameWriter {
    key: [u8; 32],
    counter: u64,
}

impl FrameWriter {
    pub fn new(key: [u8; 32]) -> Self { FrameWriter { key, counter: 0 } }
    pub fn seal(&mut self, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(data.len() + data.len() / FRAME_MAX * 18 + 18);
        for chunk in data.chunks(FRAME_MAX) {
            let len = (chunk.len() as u16).to_le_bytes();
            out.extend_from_slice(&len);
            out.extend(seal(&self.key, nonce_of(self.counter), &len, chunk));
            self.counter += 1;
        }
        out
    }
}

pub struct FrameReader {
    key: [u8; 32],
    counter: u64,
    buf: Vec<u8>,
}

impl FrameReader {
    pub fn new(key: [u8; 32]) -> Self { FrameReader { key, counter: 0, buf: Vec::new() } }
    /// Adds received bytes; returns everything that could be decrypted. `Err` when a frame does not verify.
    pub fn feed(&mut self, bytes: &[u8]) -> Result<Vec<u8>, ()> {
        self.buf.extend_from_slice(bytes);
        let mut out = Vec::new();
        loop {
            if self.buf.len() < 2 { break }
            let len = u16::from_le_bytes([self.buf[0], self.buf[1]]) as usize;
            if len > FRAME_MAX { return Err(()) }
            if self.buf.len() < 2 + len + 16 { break }
            let plain = open(&self.key, nonce_of(self.counter), &self.buf[..2], &self.buf[2..2 + len + 16]).ok_or(())?;
            self.counter += 1;
            out.extend(plain);
            self.buf.drain(..2 + len + 16);
        }
        Ok(out)
    }
}

// ---------------------------------------------------------------- setup code, payload, identity

/// Codes the specification does not allow.
pub fn code_allowed(digits: &str) -> bool {
    digits.len() == 8 && digits.bytes().all(|b| b.is_ascii_digit())
        && !matches!(digits, "00000000" | "11111111" | "22222222" | "33333333" | "44444444" | "55555555" | "66666666" | "77777777" | "88888888" | "99999999" | "12345678" | "87654321")
}

pub fn format_code(digits: &str) -> String {
    format!("{}-{}-{}", &digits[..3], &digits[3..5], &digits[5..])
}

pub fn new_setup_code() -> String {
    loop {
        let n = u32::from_le_bytes(rand_bytes::<4>());
        if n >= u32::MAX - u32::MAX % 100_000_000 { continue }
        let digits = format!("{:08}", n % 100_000_000);
        if code_allowed(&digits) { return format_code(&digits) }
    }
}

pub fn new_setup_id() -> String {
    const A: &[u8] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    let mut s = String::new();
    while s.len() < 4 {
        let b = rand_bytes::<1>()[0];
        if (b as usize) < 252 { s.push(A[b as usize % 36] as char) }
    }
    s
}

pub fn new_device_id() -> String {
    let b = rand_bytes::<6>();
    b.iter().map(|x| format!("{x:02X}")).collect::<Vec<_>>().join(":")
}

/// `X-HM://` + 9 characters (base 36: version, category, flags "IP", the 8 digits) + the setup ID.
pub fn setup_uri(code: &str, category: u8, setup_id: &str) -> String {
    let digits: u64 = code.replace('-', "").parse().unwrap_or(0);
    let payload: u64 = ((category as u64) << 31) | (2u64 << 27) | digits;
    let mut s = Vec::new();
    let mut n = payload;
    while n > 0 { s.push(b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[(n % 36) as usize]); n /= 36 }
    while s.len() < 9 { s.push(b'0') }
    s.reverse();
    format!("X-HM://{}{}", String::from_utf8(s).unwrap_or_default(), setup_id)
}

/// The `sh` field of the advert: the first 4 bytes of SHA-512(setup ID + device ID), base64.
pub fn setup_hash(setup_id: &str, device_id: &str) -> String {
    use base64::Engine;
    let h = sha512(&[setup_id.as_bytes(), device_id.as_bytes()]);
    base64::engine::general_purpose::STANDARD.encode(&h[..4])
}

#[derive(Clone)]
pub struct Identity {
    pub device_id: String,
    pub ltsk: [u8; 32],
    pub setup_code: String,
    pub setup_id: String,
}

impl Identity {
    pub fn generate() -> Self {
        Identity { device_id: new_device_id(), ltsk: rand_bytes::<32>(), setup_code: new_setup_code(), setup_id: new_setup_id() }
    }
    pub fn signing(&self) -> SigningKey { SigningKey::from_bytes(&self.ltsk) }
    pub fn ltpk(&self) -> [u8; 32] { self.signing().verifying_key().to_bytes() }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Pairing {
    pub id: String,
    pub ltpk: [u8; 32],
    pub admin: bool,
}

// ---------------------------------------------------------------- the server

/// What the bridge shows and does; the protocol part knows nothing about games.
pub trait Host: Send + Sync + 'static {
    /// The `accessories` array of GET /accessories.
    fn accessories(&self) -> Value;
    fn read(&self, aid: u64, iid: u64) -> Option<Value>;
    /// `Err` is a HAP status code (for example -70404 for a read-only value).
    fn write(&self, aid: u64, iid: u64, value: &Value) -> Result<(), i32>;
    fn can_notify(&self, aid: u64, iid: u64) -> bool;
    /// The list of pairings changed (a controller was added or removed): save it.
    fn pairings_changed(&self, _list: &[Pairing]) {}
    fn log(&self, _msg: &str) {}
}

const MAX_TRIES: u32 = 100;
const MAX_PAIRINGS: usize = 16;
/// How old an unfinished pair-setup of another, still open connection must be before a new one may replace it.
/// The setup of a connection itself never expires: the controller waits for the person between M2 and M3
/// (typing the code, the notice about an uncertified accessory), and HAP-NodeJS puts no time limit there either.
const SETUP_TAKEOVER: Duration = Duration::from_secs(30);
/// How long the connection that runs a pair-setup may be silent.
const SETUP_WAIT: Duration = Duration::from_secs(600);
/// A connection that has not finished pair-verify yet (no controller is known on it) may be silent for this
/// long, and may stay open for `UNPAIRED_LIFE` at most. A verified session may stay idle for hours.
#[cfg(not(test))]
const UNPAIRED_IDLE: Duration = Duration::from_secs(30);
#[cfg(not(test))]
const UNPAIRED_LIFE: Duration = Duration::from_secs(90);
#[cfg(test)]
const UNPAIRED_IDLE: Duration = Duration::from_secs(4);
#[cfg(test)]
const UNPAIRED_LIFE: Duration = Duration::from_secs(12);

/// How far a controller got since the bridge started: what the settings page shows when pairing fails.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Debug)]
pub enum Reach {
    Nothing,
    /// a connection arrived
    Connected,
    /// a pair-setup began
    Pairing,
    /// the proof of the code did not match
    WrongCode,
    Paired,
    /// a paired controller verified itself
    SignedIn,
}

impl Reach {
    fn from_u8(n: u8) -> Reach {
        match n { 1 => Reach::Connected, 2 => Reach::Pairing, 3 => Reach::WrongCode, 4 => Reach::Paired, 5 => Reach::SignedIn, _ => Reach::Nothing }
    }
    pub fn name(self) -> &'static str {
        match self { Reach::Nothing => "none", Reach::Connected => "connected", Reach::Pairing => "pairing", Reach::WrongCode => "wrong_code", Reach::Paired => "paired", Reach::SignedIn => "signed_in" }
    }
}

struct Setup {
    /// the connection that started it: only it goes on with it, and it is freed when that connection closes
    owner: u64,
    srp: SrpServer,
    started: Instant,
    /// 2: B sent, 4: proof checked, waiting for M5
    stage: u8,
}

#[derive(Default)]
struct Flow {
    busy: bool,
    queued: Vec<(u64, u64, Value)>,
}

struct Out {
    stream: TcpStream,
    enc: Option<FrameWriter>,
}

pub struct Session {
    out: Mutex<Out>,
    flow: Mutex<Flow>,
    subs: Mutex<HashSet<(u64, u64)>>,
    controller: Mutex<Option<String>>,
    /// a timed write announced with PUT /prepare: (pid, deadline)
    timed: Mutex<Option<(u64, Instant)>>,
    id: u64,
}

impl Session {
    fn write_raw(&self, bytes: &[u8]) -> std::io::Result<()> {
        let mut o = self.out.lock().unwrap();
        let data = match o.enc.as_mut() { Some(e) => e.seal(bytes), None => bytes.to_vec() };
        o.stream.write_all(&data)
    }

    fn event_bytes(list: &[(u64, u64, Value)]) -> Vec<u8> {
        let body = json!({"characteristics": list.iter().map(|(a, i, v)| json!({"aid": a, "iid": i, "value": v})).collect::<Vec<_>>()}).to_string();
        format!("EVENT/1.0 200 OK\r\nContent-Type: application/hap+json\r\nContent-Length: {}\r\n\r\n{body}", body.len()).into_bytes()
    }

    /// An event goes out at once, or after the answer that is being written right now.
    fn event(&self, aid: u64, iid: u64, value: Value) {
        if !self.subs.lock().unwrap().contains(&(aid, iid)) { return }
        let mut f = self.flow.lock().unwrap();
        if f.busy {
            f.queued.retain(|(a, i, _)| (*a, *i) != (aid, iid));
            f.queued.push((aid, iid, value));
            return;
        }
        drop(f);
        let _ = self.write_raw(&Self::event_bytes(&[(aid, iid, value)]));
    }

    fn finish(&self) {
        let list = {
            let mut f = self.flow.lock().unwrap();
            f.busy = false;
            std::mem::take(&mut f.queued)
        };
        if !list.is_empty() { let _ = self.write_raw(&Self::event_bytes(&list)); }
    }

    fn shutdown(&self) {
        let _ = self.out.lock().unwrap().stream.shutdown(Shutdown::Both);
    }
}

struct Request {
    method: String,
    path: String,
    query: String,
    body: Vec<u8>,
}

struct Reply {
    status: u16,
    ctype: &'static str,
    body: Vec<u8>,
    close: bool,
}

impl Reply {
    fn tlv(body: Vec<u8>) -> Reply { Reply { status: 200, ctype: "application/pairing+tlv8", body, close: false } }
    fn json(status: u16, v: Value) -> Reply { Reply { status, ctype: "application/hap+json", body: v.to_string().into_bytes(), close: false } }
    fn empty(status: u16) -> Reply { Reply { status, ctype: "", body: Vec::new(), close: false } }
    fn bytes(&self) -> Vec<u8> {
        let text = match self.status { 200 => "OK", 204 => "No Content", 207 => "Multi-Status", 400 => "Bad Request", 404 => "Not Found", 470 => "Connection Authorization Required", 500 => "Internal Server Error", _ => "Error" };
        let mut head = format!("HTTP/1.1 {} {text}\r\n", self.status);
        if self.status != 204 {
            if !self.ctype.is_empty() { head += &format!("Content-Type: {}\r\n", self.ctype) }
            head += &format!("Content-Length: {}\r\n", self.body.len());
        }
        head += "\r\n";
        let mut v = head.into_bytes();
        v.extend_from_slice(&self.body);
        v
    }
}

/// One request off the front of the buffer. `Ok(None)`: not complete yet. `Err`: not HTTP, or too big.
fn take_request(buf: &mut Vec<u8>) -> Result<Option<Request>, ()> {
    let Some(end) = buf.windows(4).position(|w| w == b"\r\n\r\n") else {
        return if buf.len() > 16 * 1024 { Err(()) } else { Ok(None) };
    };
    let head = std::str::from_utf8(&buf[..end]).map_err(|_| ())?;
    let mut lines = head.split("\r\n");
    let mut first = lines.next().ok_or(())?.split_whitespace();
    let (method, target) = (first.next().ok_or(())?.to_string(), first.next().ok_or(())?.to_string());
    let mut len = 0usize;
    for l in lines {
        if let Some((k, v)) = l.split_once(':') {
            if k.trim().eq_ignore_ascii_case("content-length") { len = v.trim().parse().map_err(|_| ())? }
        }
    }
    if len > 256 * 1024 { return Err(()) }
    if buf.len() < end + 4 + len { return Ok(None) }
    let body = buf[end + 4..end + 4 + len].to_vec();
    buf.drain(..end + 4 + len);
    let (path, query) = target.split_once('?').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((target, String::new()));
    Ok(Some(Request { method, path, query, body }))
}

/// What pair-verify keeps between its two messages, and the keys it hands to the session.
#[derive(Default)]
struct Conn {
    verify: Option<([u8; 32], [u8; 32], [u8; 32])>, // accessory public, controller public, shared secret
    upgrade: Option<(FrameReader, FrameWriter, String)>,
}

pub struct Server {
    identity: Identity,
    host: Arc<dyn Host>,
    pairings: Mutex<Vec<Pairing>>,
    setup: Mutex<Option<Setup>>,
    failures: AtomicU32,
    reach: AtomicU8,
    sessions: Mutex<Vec<Arc<Session>>>,
    next_id: AtomicU64,
    closed: AtomicBool,
}

impl Server {
    pub fn new(identity: Identity, pairings: Vec<Pairing>, host: Arc<dyn Host>) -> Arc<Server> {
        Arc::new(Server { identity, host, pairings: Mutex::new(pairings), setup: Mutex::new(None), failures: AtomicU32::new(0), reach: AtomicU8::new(0), sessions: Mutex::new(Vec::new()), next_id: AtomicU64::new(1), closed: AtomicBool::new(false) })
    }

    #[cfg(test)]
    pub fn identity(&self) -> &Identity { &self.identity }
    pub fn pairings(&self) -> Vec<Pairing> { self.pairings.lock().unwrap().clone() }
    pub fn is_paired(&self) -> bool { !self.pairings.lock().unwrap().is_empty() }
    #[cfg(test)]
    pub fn sessions(&self) -> usize { self.sessions.lock().unwrap().len() }

    /// How far a controller got since this server started.
    pub fn reach(&self) -> Reach { Reach::from_u8(self.reach.load(Ordering::SeqCst)) }

    /// Closes every connection; new ones are refused afterwards.
    pub fn close_all(&self) {
        self.closed.store(true, Ordering::SeqCst);
        for s in self.sessions.lock().unwrap().drain(..) { s.shutdown() }
    }

    /// Forgets every controller (a reset) and closes their connections.
    pub fn remove_all_pairings(&self) {
        self.pairings.lock().unwrap().clear();
        self.reach.fetch_min(Reach::Connected as u8, Ordering::SeqCst);
        for s in self.sessions.lock().unwrap().drain(..) { s.shutdown() }
        self.host.pairings_changed(&[]);
    }

    /// Forgets one controller (and all of them when it was the last administrator) and closes its connections.
    pub fn remove_pairing(&self, id: &str) {
        let left = {
            let mut list = self.pairings.lock().unwrap();
            list.retain(|p| p.id != id);
            if !list.iter().any(|p| p.admin) { list.clear() }
            self.host.pairings_changed(&list);
            list.clone()
        };
        if left.is_empty() { self.reach.fetch_min(Reach::Connected as u8, Ordering::SeqCst); }
        for s in self.sessions.lock().unwrap().iter() {
            let c = s.controller.lock().unwrap().clone();
            if left.is_empty() || c.as_deref() == Some(id) { s.shutdown() }
        }
    }

    /// A characteristic changed: sent to every controller that asked for it.
    pub fn notify(&self, aid: u64, iid: u64, value: Value) {
        let list: Vec<Arc<Session>> = self.sessions.lock().unwrap().clone();
        for s in list { s.event(aid, iid, value.clone()) }
    }

    /// Serves one connection until it closes. Call it on its own thread.
    pub fn serve(self: &Arc<Self>, mut stream: TcpStream) {
        if self.closed.load(Ordering::SeqCst) { return }
        self.reach.fetch_max(Reach::Connected as u8, Ordering::SeqCst);
        let _ = stream.set_nodelay(true);
        // a controller that vanished must not hold up an event for ever
        let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
        let Ok(wr) = stream.try_clone() else { return };
        let sess = Arc::new(Session { out: Mutex::new(Out { stream: wr, enc: None }), flow: Mutex::new(Flow::default()), subs: Mutex::new(HashSet::new()), controller: Mutex::new(None), timed: Mutex::new(None), id: self.next_id.fetch_add(1, Ordering::SeqCst) });
        let mut conn = Conn::default();
        let mut dec: Option<FrameReader> = None;
        let (mut buf, mut chunk) = (Vec::new(), [0u8; 4096]);
        let mut opened = Instant::now();
        'conn: loop {
            // until a controller is verified, idle sockets must not fill the connection slots
            // the connection that runs a pair-setup waits for the person, so it gets much longer
            let setting_up = dec.is_none() && self.setup.lock().unwrap().as_ref().is_some_and(|s| s.owner == sess.id);
            let (idle, life) = if setting_up { (SETUP_WAIT, SETUP_WAIT) } else { (UNPAIRED_IDLE, UNPAIRED_LIFE) };
            let wait = if dec.is_none() { life.checked_sub(opened.elapsed()).map(|left| left.min(idle)) } else { None };
            if dec.is_none() && wait.is_none() { break }
            if stream.set_read_timeout(wait).is_err() { break }
            let n = match stream.read(&mut chunk) { Ok(0) | Err(_) => break, Ok(n) => n };
            match dec.as_mut() {
                Some(d) => match d.feed(&chunk[..n]) { Ok(p) => buf.extend(p), Err(_) => break },
                None => buf.extend_from_slice(&chunk[..n]),
            }
            loop {
                let req = match take_request(&mut buf) { Ok(Some(r)) => r, Ok(None) => break, Err(_) => break 'conn };
                sess.flow.lock().unwrap().busy = true;
                // pairing may have taken minutes: the limits for an unverified connection start again after it
                if req.path == "/pair-setup" { opened = Instant::now() }
                let reply = self.route(&sess, &mut conn, req);
                // a verified controller is in the list before it hears that it is in. Removing a pairing forgets it first and
                // closes the listed connections after, so one removed at this very moment is caught by either of the two.
                if let Some((_, _, id)) = conn.upgrade.as_ref() {
                    *sess.controller.lock().unwrap() = Some(id.clone());
                    self.sessions.lock().unwrap().push(sess.clone());
                    if self.closed.load(Ordering::SeqCst) || !self.pairings.lock().unwrap().iter().any(|p| p.id == *id) { break 'conn }
                }
                if sess.write_raw(&reply.bytes()).is_err() { break 'conn }
                if let Some((r, w, _)) = conn.upgrade.take() {
                    sess.out.lock().unwrap().enc = Some(w);
                    dec = Some(r);
                }
                sess.finish();
                if reply.close { break 'conn }
            }
        }
        self.sessions.lock().unwrap().retain(|s| s.id != sess.id);
        // an unfinished pair-setup of this connection does not block the next controller
        { let mut slot = self.setup.lock().unwrap(); if slot.as_ref().is_some_and(|s| s.owner == sess.id) { *slot = None } }
        sess.shutdown();
    }

    fn route(&self, sess: &Arc<Session>, conn: &mut Conn, req: Request) -> Reply {
        match (req.method.as_str(), req.path.as_str()) {
            ("POST", "/pair-setup") => return self.pair_setup(sess.id, &req.body),
            ("POST", "/pair-verify") => return self.pair_verify(conn, &req.body),
            ("POST", "/identify") => {
                return if self.is_paired() { Reply::json(400, json!({"status": -70401})) } else { Reply::empty(204) };
            }
            _ => {}
        }
        let Some(me) = sess.controller.lock().unwrap().clone() else { return Reply::json(470, json!({"status": -70402})) };
        match (req.method.as_str(), req.path.as_str()) {
            ("GET", "/accessories") => Reply::json(200, json!({"accessories": self.host.accessories()})),
            ("GET", "/characteristics") => self.get_characteristics(sess, &req.query),
            ("PUT", "/characteristics") => self.put_characteristics(sess, &req.body),
            ("PUT", "/prepare") => self.prepare_write(sess, &req.body),
            ("POST", "/pairings") => self.pairings_request(&me, &req.body),
            _ => Reply::json(404, json!({"status": -70409})),
        }
    }

    // ---- pair-setup

    fn pair_setup(&self, owner: u64, body: &[u8]) -> Reply {
        let Some(items) = tlv::decode(body) else { return Reply::empty(400) };
        let state = tlv::state(&items).unwrap_or(0);
        let fail = |code: u8| Reply::tlv(tlv::error(state.wrapping_add(1), code));
        if self.is_paired() { return fail(tlv::ERR_UNAVAILABLE) }
        match state {
            1 => {
                if self.failures.load(Ordering::SeqCst) >= MAX_TRIES { return fail(tlv::ERR_MAX_TRIES) }
                let mut slot = self.setup.lock().unwrap();
                // a half-finished setup of another connection holds the slot for a while; the same connection starts over
                if slot.as_ref().map(|s| s.owner != owner && s.started.elapsed() < SETUP_TAKEOVER).unwrap_or(false) { return fail(tlv::ERR_BUSY) }
                let srp = SrpServer::generate(group3072(), sha512, b"Pair-Setup", self.identity.setup_code.as_bytes(), rand_bytes::<16>().to_vec());
                let m2 = tlv::encode(&[(tlv::STATE, &[2]), (tlv::PUBLIC_KEY, &srp.public_b()), (tlv::SALT, srp.salt())]);
                *slot = Some(Setup { owner, srp, started: Instant::now(), stage: 2 });
                self.reach.store(Reach::Pairing as u8, Ordering::SeqCst);
                Reply::tlv(m2)
            }
            3 => {
                let mut slot = self.setup.lock().unwrap();
                let Some(s) = slot.as_mut().filter(|s| s.owner == owner && s.stage == 2) else { return fail(tlv::ERR_UNKNOWN) };
                let (Some(a), Some(m1)) = (tlv::get(&items, tlv::PUBLIC_KEY), tlv::get(&items, tlv::PROOF)) else { return fail(tlv::ERR_UNKNOWN) };
                match s.srp.check_client(a, m1) {
                    Some(m2) => { s.stage = 4; s.started = Instant::now(); Reply::tlv(tlv::encode(&[(tlv::STATE, &[4]), (tlv::PROOF, &m2)])) }
                    None => {
                        *slot = None;
                        self.failures.fetch_add(1, Ordering::SeqCst);
                        self.reach.store(Reach::WrongCode as u8, Ordering::SeqCst);
                        self.host.log("a controller used a wrong setup code");
                        fail(tlv::ERR_AUTH)
                    }
                }
            }
            5 => self.pair_setup_m5(owner, &items),
            _ => fail(tlv::ERR_UNKNOWN),
        }
    }

    fn pair_setup_m5(&self, owner: u64, items: &[(u8, Vec<u8>)]) -> Reply {
        let fail = |code: u8| Reply::tlv(tlv::error(6, code));
        let mut slot = self.setup.lock().unwrap();
        let Some(s) = slot.take_if(|s| s.owner == owner).filter(|s| s.stage == 4) else { return fail(tlv::ERR_UNKNOWN) };
        let Some(k) = s.srp.session_key().map(|k| k.to_vec()) else { return fail(tlv::ERR_UNKNOWN) };
        let Some(enc) = tlv::get(items, tlv::ENCRYPTED) else { return fail(tlv::ERR_UNKNOWN) };
        let key = hkdf32(&k, b"Pair-Setup-Encrypt-Salt", b"Pair-Setup-Encrypt-Info");
        let Some(plain) = open(&key, nonce_text(b"PS-Msg05"), &[], enc) else { return fail(tlv::ERR_AUTH) };
        let Some(sub) = tlv::decode(&plain) else { return fail(tlv::ERR_AUTH) };
        let (Some(id), Some(pk), Some(sig)) = (tlv::get(&sub, tlv::IDENTIFIER), tlv::get(&sub, tlv::PUBLIC_KEY), tlv::get(&sub, tlv::SIGNATURE)) else { return fail(tlv::ERR_AUTH) };
        let ios_x = hkdf32(&k, b"Pair-Setup-Controller-Sign-Salt", b"Pair-Setup-Controller-Sign-Info");
        let info: Vec<u8> = [&ios_x[..], id, pk].concat();
        let Some(ltpk) = <[u8; 32]>::try_from(pk).ok() else { return fail(tlv::ERR_AUTH) };
        if !verify_sig(&ltpk, &info, sig) { self.failures.fetch_add(1, Ordering::SeqCst); return fail(tlv::ERR_AUTH) }
        let Ok(id) = String::from_utf8(id.to_vec()) else { return fail(tlv::ERR_AUTH) };
        // our half
        let acc_x = hkdf32(&k, b"Pair-Setup-Accessory-Sign-Salt", b"Pair-Setup-Accessory-Sign-Info");
        let did = self.identity.device_id.as_bytes();
        let ours = self.identity.ltpk();
        let sig = self.identity.signing().sign(&[&acc_x[..], did, &ours[..]].concat()).to_bytes();
        let sub = tlv::encode(&[(tlv::IDENTIFIER, did), (tlv::PUBLIC_KEY, &ours), (tlv::SIGNATURE, &sig)]);
        let enc = seal(&key, nonce_text(b"PS-Msg06"), &[], &sub);
        {
            let mut list = self.pairings.lock().unwrap();
            list.clear();
            list.push(Pairing { id, ltpk, admin: true });
            self.host.pairings_changed(&list);
        }
        self.failures.store(0, Ordering::SeqCst);
        self.reach.store(Reach::Paired as u8, Ordering::SeqCst);
        self.host.log("a controller paired");
        Reply::tlv(tlv::encode(&[(tlv::STATE, &[6]), (tlv::ENCRYPTED, &enc)]))
    }

    // ---- pair-verify

    fn pair_verify(&self, conn: &mut Conn, body: &[u8]) -> Reply {
        let Some(items) = tlv::decode(body) else { return Reply::empty(400) };
        let state = tlv::state(&items).unwrap_or(0);
        let fail = |code: u8| Reply::tlv(tlv::error(state.wrapping_add(1), code));
        match state {
            1 => {
                let Some(ctrl_pk) = tlv::get(&items, tlv::PUBLIC_KEY).and_then(|p| <[u8; 32]>::try_from(p).ok()) else { return fail(tlv::ERR_UNKNOWN) };
                let secret = rand_bytes::<32>();
                let acc_pk = x25519_dalek::x25519(secret, x25519_dalek::X25519_BASEPOINT_BYTES);
                let shared = x25519_dalek::x25519(secret, ctrl_pk);
                if shared == [0u8; 32] { return fail(tlv::ERR_UNKNOWN) }
                let did = self.identity.device_id.as_bytes();
                let sig = self.identity.signing().sign(&[&acc_pk[..], did, &ctrl_pk[..]].concat()).to_bytes();
                let sub = tlv::encode(&[(tlv::IDENTIFIER, did), (tlv::SIGNATURE, &sig)]);
                let key = hkdf32(&shared, b"Pair-Verify-Encrypt-Salt", b"Pair-Verify-Encrypt-Info");
                let enc = seal(&key, nonce_text(b"PV-Msg02"), &[], &sub);
                conn.verify = Some((acc_pk, ctrl_pk, shared));
                Reply::tlv(tlv::encode(&[(tlv::STATE, &[2]), (tlv::PUBLIC_KEY, &acc_pk), (tlv::ENCRYPTED, &enc)]))
            }
            3 => {
                let Some((acc_pk, ctrl_pk, shared)) = conn.verify.take() else { return fail(tlv::ERR_UNKNOWN) };
                let Some(enc) = tlv::get(&items, tlv::ENCRYPTED) else { return fail(tlv::ERR_UNKNOWN) };
                let key = hkdf32(&shared, b"Pair-Verify-Encrypt-Salt", b"Pair-Verify-Encrypt-Info");
                let Some(plain) = open(&key, nonce_text(b"PV-Msg03"), &[], enc) else { return fail(tlv::ERR_AUTH) };
                let Some(sub) = tlv::decode(&plain) else { return fail(tlv::ERR_AUTH) };
                let (Some(id), Some(sig)) = (tlv::get(&sub, tlv::IDENTIFIER), tlv::get(&sub, tlv::SIGNATURE)) else { return fail(tlv::ERR_AUTH) };
                let id_s = String::from_utf8_lossy(id).to_string();
                let Some(p) = self.pairings.lock().unwrap().iter().find(|p| p.id == id_s).cloned() else { return fail(tlv::ERR_AUTH) };
                if !verify_sig(&p.ltpk, &[&ctrl_pk[..], id, &acc_pk[..]].concat(), sig) { return fail(tlv::ERR_AUTH) }
                let to_ctrl = hkdf32(&shared, b"Control-Salt", b"Control-Read-Encryption-Key");
                let to_acc = hkdf32(&shared, b"Control-Salt", b"Control-Write-Encryption-Key");
                conn.upgrade = Some((FrameReader::new(to_acc), FrameWriter::new(to_ctrl), id_s));
                self.reach.store(Reach::SignedIn as u8, Ordering::SeqCst);
                Reply::tlv(tlv::encode(&[(tlv::STATE, &[4])]))
            }
            _ => fail(tlv::ERR_UNKNOWN),
        }
    }

    // ---- /pairings

    fn pairings_request(&self, me: &str, body: &[u8]) -> Reply {
        let Some(items) = tlv::decode(body) else { return Reply::empty(400) };
        let err = |code: u8| Reply::tlv(tlv::error(2, code));
        let is_admin = self.pairings.lock().unwrap().iter().any(|p| p.id == me && p.admin);
        if !is_admin { return err(tlv::ERR_AUTH) }
        let method = tlv::get(&items, tlv::METHOD).and_then(|v| v.first().copied()).unwrap_or(255);
        let ident = tlv::get(&items, tlv::IDENTIFIER).map(|v| String::from_utf8_lossy(v).to_string());
        let mut close = false;
        match method {
            3 => {
                let (Some(id), Some(pk)) = (ident, tlv::get(&items, tlv::PUBLIC_KEY).and_then(|p| <[u8; 32]>::try_from(p).ok())) else { return err(tlv::ERR_UNKNOWN) };
                let admin = tlv::get(&items, tlv::PERMISSIONS).and_then(|v| v.first().copied()).unwrap_or(0) == 1;
                let mut list = self.pairings.lock().unwrap();
                match list.iter().position(|p| p.id == id) {
                    Some(i) if list[i].ltpk == pk => list[i].admin = admin,
                    Some(_) => return err(tlv::ERR_UNKNOWN),
                    None if list.len() >= MAX_PAIRINGS => return err(tlv::ERR_MAX_PEERS),
                    None => list.push(Pairing { id, ltpk: pk, admin }),
                }
                self.host.pairings_changed(&list);
            }
            4 => {
                let Some(id) = ident else { return err(tlv::ERR_UNKNOWN) };
                let left = {
                    let mut list = self.pairings.lock().unwrap();
                    list.retain(|p| p.id != id);
                    // the last administrator gone: the accessory is unpaired again
                    if !list.iter().any(|p| p.admin) { list.clear() }
                    self.host.pairings_changed(&list);
                    list.clone()
                };
                let all_gone = left.is_empty();
                close = id == me || all_gone;
                for s in self.sessions.lock().unwrap().iter() {
                    let c = s.controller.lock().unwrap().clone();
                    if c.as_deref() != Some(me) && (all_gone || c.as_deref() == Some(id.as_str())) { s.shutdown() }
                }
            }
            5 => {
                let list = self.pairings.lock().unwrap().clone();
                let mut out = vec![(tlv::STATE, vec![2u8])];
                for (n, p) in list.iter().enumerate() {
                    if n > 0 { out.push((tlv::SEPARATOR, Vec::new())) }
                    out.push((tlv::IDENTIFIER, p.id.as_bytes().to_vec()));
                    out.push((tlv::PUBLIC_KEY, p.ltpk.to_vec()));
                    out.push((tlv::PERMISSIONS, vec![p.admin as u8]));
                }
                let refs: Vec<(u8, &[u8])> = out.iter().map(|(t, v)| (*t, v.as_slice())).collect();
                return Reply::tlv(tlv::encode(&refs));
            }
            _ => return err(tlv::ERR_UNKNOWN),
        }
        let mut r = Reply::tlv(tlv::encode(&[(tlv::STATE, &[2])]));
        r.close = close;
        r
    }

    // ---- /characteristics

    fn get_characteristics(&self, sess: &Arc<Session>, query: &str) -> Reply {
        let param = |name: &str| query.split('&').find_map(|p| p.split_once('=').filter(|(k, _)| *k == name).map(|(_, v)| v));
        let flag = |name: &str| matches!(param(name), Some("1") | Some("true"));
        let (meta, perms, kind, ev) = (flag("meta"), flag("perms"), flag("type"), flag("ev"));
        let ids = param("id").unwrap_or("");
        // the description of the accessories is only needed for the extra fields and for a refused read
        let mut tree: Option<Value> = None;
        let (mut list, mut bad) = (Vec::new(), false);
        for part in ids.split(',').filter(|p| !p.is_empty()) {
            let parsed = part.split_once('.').and_then(|(a, i)| Some((a.parse::<u64>().ok()?, i.parse::<u64>().ok()?)));
            let value = parsed.and_then(|(a, i)| self.host.read(a, i));
            let (a, i) = parsed.unwrap_or((0, 0));
            let described = if value.is_none() || meta || perms || kind {
                find_characteristic(tree.get_or_insert_with(|| self.host.accessories()), a, i)
            } else { None };
            let Some(v) = value else {
                bad = true;
                let write_only = described.as_ref().is_some_and(|c| c["perms"].as_array().is_some_and(|p| !p.iter().any(|x| x == "pr")));
                list.push(json!({"aid": a, "iid": i, "status": if write_only { -70405 } else { -70409 }}));
                continue;
            };
            let mut e = json!({"aid": a, "iid": i, "value": v, "status": 0});
            if let Some(c) = &described {
                if meta { for k in ["format", "unit", "minValue", "maxValue", "minStep", "maxLen"] { if let Some(x) = c.get(k) { e[k] = x.clone() } } }
                if perms { if let Some(x) = c.get("perms") { e["perms"] = x.clone() } }
                if kind { if let Some(x) = c.get("type") { e["type"] = x.clone() } }
            }
            if ev { e["ev"] = json!(sess.subs.lock().unwrap().contains(&(a, i))) }
            list.push(e);
        }
        if !bad { for e in list.iter_mut() { e.as_object_mut().map(|o| o.remove("status")); } }
        Reply::json(if bad { 207 } else { 200 }, json!({"characteristics": list}))
    }

    /// PUT /prepare: the next write of this connection carries the same `pid` and arrives within `ttl` milliseconds.
    fn prepare_write(&self, sess: &Arc<Session>, body: &[u8]) -> Reply {
        let v = serde_json::from_slice::<Value>(body).unwrap_or(Value::Null);
        let (Some(ttl), Some(pid)) = (v.get("ttl").and_then(|x| x.as_u64()), v.get("pid").and_then(|x| x.as_u64())) else { return Reply::json(200, json!({"status": -70410})) };
        *sess.timed.lock().unwrap() = Some((pid, Instant::now() + Duration::from_millis(ttl.min(3_600_000))));
        Reply::json(200, json!({"status": 0}))
    }

    fn put_characteristics(&self, sess: &Arc<Session>, body: &[u8]) -> Reply {
        let Ok(v) = serde_json::from_slice::<Value>(body) else { return Reply::empty(400) };
        let Some(items) = v.get("characteristics").and_then(|c| c.as_array()) else { return Reply::empty(400) };
        // a timed write is only carried out when it was prepared and is still in time
        let prepared = sess.timed.lock().unwrap().take();
        let late = v.get("pid").is_some_and(|p| !prepared.is_some_and(|(pid, until)| p.as_u64() == Some(pid) && Instant::now() <= until));
        let (mut out, mut bad) = (Vec::new(), false);
        for it in items {
            let (Some(aid), Some(iid)) = (it.get("aid").and_then(|x| x.as_u64()), it.get("iid").and_then(|x| x.as_u64())) else { return Reply::empty(400) };
            let mut status = if late { -70410 } else { 0 };
            if let Some(ev) = it.get("ev").and_then(|x| x.as_bool()) {
                if late {}
                else if !self.host.can_notify(aid, iid) { status = -70406 }
                else if ev { sess.subs.lock().unwrap().insert((aid, iid)); }
                else { sess.subs.lock().unwrap().remove(&(aid, iid)); }
            }
            if status == 0 {
                if let Some(val) = it.get("value") {
                    if let Err(code) = self.host.write(aid, iid, val) { status = code }
                }
            }
            if status != 0 { bad = true }
            out.push(json!({"aid": aid, "iid": iid, "status": status}));
        }
        if bad { Reply::json(207, json!({"characteristics": out})) } else { Reply::empty(204) }
    }
}

/// One characteristic in the `accessories` array, by accessory and instance ID.
fn find_characteristic(accessories: &Value, aid: u64, iid: u64) -> Option<Value> {
    accessories.as_array()?.iter().find(|a| a["aid"].as_u64() == Some(aid))?["services"].as_array()?.iter()
        .filter_map(|s| s["characteristics"].as_array()).flatten()
        .find(|c| c["iid"].as_u64() == Some(iid)).cloned()
}

fn verify_sig(ltpk: &[u8; 32], msg: &[u8], sig: &[u8]) -> bool {
    let (Ok(vk), Ok(sig)) = (VerifyingKey::from_bytes(ltpk), <[u8; 64]>::try_from(sig).map(|s| Signature::from_bytes(&s))) else { return false };
    vk.verify(msg, &sig).is_ok()
}

#[cfg(test)]
#[path = "hapcore_tests.rs"]
mod tests;
