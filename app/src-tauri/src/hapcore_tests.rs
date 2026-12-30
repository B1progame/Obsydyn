use super::*;
use crate::hapnum::vector as rfc;
use std::net::{SocketAddr, TcpListener};
use std::sync::atomic::AtomicUsize;

fn sha1(parts: &[&[u8]]) -> Vec<u8> {
    use sha1::Digest as _;
    let mut h = sha1::Sha1::new();
    for p in parts { h.update(p) }
    h.finalize().to_vec()
}

fn big(h: &str) -> BigUint { BigUint::from_bytes_be(&unhex(h).unwrap()) }

// ---------------------------------------------------------------- TLV8

#[test]
fn tlv_round_trip_with_fragments_and_separators() {
    let long = vec![7u8; 600];
    let b = tlv::encode(&[(tlv::STATE, &[1]), (tlv::PUBLIC_KEY, &long), (tlv::SEPARATOR, &[]), (tlv::IDENTIFIER, b"abc")]);
    // 600 bytes are 255 + 255 + 90
    assert_eq!(b.len(), 3 + (2 + 255) * 2 + 2 + 90 + 2 + 2 + 3);
    let items = tlv::decode(&b).unwrap();
    assert_eq!(items.len(), 4);
    assert_eq!(tlv::state(&items), Some(1));
    assert_eq!(tlv::get(&items, tlv::PUBLIC_KEY).unwrap(), &long[..]);
    assert_eq!(tlv::get(&items, tlv::IDENTIFIER).unwrap(), b"abc");
    assert!(items.iter().any(|(t, v)| *t == tlv::SEPARATOR && v.is_empty()));
}

#[test]
fn tlv_known_bytes_and_cut_off_data() {
    assert_eq!(tlv::encode(&[(6, &[3]), (7, &[2])]), vec![6, 1, 3, 7, 1, 2]);
    assert_eq!(tlv::error(2, tlv::ERR_UNAVAILABLE), vec![6, 1, 2, 7, 1, 6]);
    assert!(tlv::decode(&[6, 1]).is_none());
    assert!(tlv::decode(&[6]).is_none());
    assert_eq!(tlv::decode(&[]).unwrap().len(), 0);
}

// ---------------------------------------------------------------- SRP

#[test]
fn srp_matches_the_rfc_5054_test_vector() {
    let grp = Group { n: big(rfc::N1024_HEX), g: BigUint::from(2u8) };
    let salt = unhex(rfc::S_HEX).unwrap();
    assert_eq!(srp_k(&grp, sha1), big(rfc::K_HEX));
    let x = srp_x(sha1, &salt, b"alice", b"password123");
    assert_eq!(x, big(rfc::X_HEX));
    assert_eq!(srp_verifier(&grp, &x), big(rfc::V_HEX));
    let client = SrpClient::new(grp.clone(), sha1, b"alice", b"password123", &unhex(rfc::A_PRIV_HEX).unwrap());
    assert_eq!(BigUint::from_bytes_be(&client.public_a()), big(rfc::A_PUB_HEX));
    // the server side computes the same verifier from the password
    let server = SrpServer::new(grp, sha1, b"alice", b"password123", salt, &unhex(rfc::B_PRIV_HEX).unwrap());
    assert_eq!(server.verifier(), &big(rfc::V_HEX));
}

#[test]
fn srp_client_and_server_agree_in_the_homekit_group_and_wrong_codes_fail() {
    let code = b"031-45-154";
    let mut server = SrpServer::generate(group3072(), sha512, b"Pair-Setup", code, vec![9u8; 16]);
    assert_eq!(server.public_b().len(), 384);
    let client = SrpClient::new(group3072(), sha512, b"Pair-Setup", code, &rand_bytes::<32>());
    let (m1, m2, key) = client.respond(server.salt(), &server.public_b()).unwrap();
    assert_eq!(server.check_client(&client.public_a(), &m1).unwrap(), m2);
    assert_eq!(server.session_key().unwrap(), &key[..]);
    assert_eq!(key.len(), 64);

    let mut server = SrpServer::generate(group3072(), sha512, b"Pair-Setup", code, vec![9u8; 16]);
    let bad = SrpClient::new(group3072(), sha512, b"Pair-Setup", b"031-45-155", &rand_bytes::<32>());
    let (m1, _, _) = bad.respond(server.salt(), &server.public_b()).unwrap();
    assert!(server.check_client(&bad.public_a(), &m1).is_none());
    assert!(server.session_key().is_none());
    // a public value of zero (or a multiple of N) would make the secret known: refused
    assert!(server.check_client(&[0u8; 384], &m1).is_none());
    assert!(server.check_client(&group3072().n.to_bytes_be(), &m1).is_none());
}

// ---------------------------------------------------------------- sessions

#[test]
fn session_framing_matches_a_reference_implementation() {
    // produced with python-cryptography: key 00..1f, counters 0 and 1
    let key: [u8; 32] = core::array::from_fn(|i| i as u8);
    let f0 = "0d0070dd2e5dc2c6cebe7e043708dbdb1fef590fa62abb678da5d06bab71cf";
    let f1 = "1d00d812a77f9a4bcc7b4cc5dd3320fcfcf4e535bf5a17445183f269bf5687ed9b26761a72718ea3442dbd43f82bfc";
    let mut w = FrameWriter::new(key);
    assert_eq!(hex(&w.seal(b"hello homekit")), f0);
    assert_eq!(hex(&w.seal(b"GET /accessories HTTP/1.1\r\n\r\n")), f1);
    let mut r = FrameReader::new(key);
    assert_eq!(r.feed(&unhex(f0).unwrap()).unwrap(), b"hello homekit");
    assert_eq!(r.feed(&unhex(f1).unwrap()).unwrap(), b"GET /accessories HTTP/1.1\r\n\r\n");
    // HKDF-SHA512 against the same reference
    assert_eq!(hex(&hkdf32(&key, b"Control-Salt", b"Control-Read-Encryption-Key")), "c09403ef8aa6c5045cbd8cf9bf3e665b2caed623af2be0e87c8f80f519914d3d");
}

#[test]
fn big_messages_split_into_frames_of_1024_and_survive_odd_chunks() {
    let key = [5u8; 32];
    let data: Vec<u8> = (0..3000u32).map(|i| (i % 251) as u8).collect();
    let mut w = FrameWriter::new(key);
    let wire = w.seal(&data);
    assert_eq!(wire.len(), 3000 + 3 * 18);
    assert_eq!(u16::from_le_bytes([wire[0], wire[1]]), 1024);
    let mut r = FrameReader::new(key);
    let mut got = Vec::new();
    for b in wire.chunks(7) { got.extend(r.feed(b).unwrap()) }
    assert_eq!(got, data);
}

#[test]
fn tampered_or_reordered_frames_are_refused() {
    let key = [5u8; 32];
    let mut w = FrameWriter::new(key);
    let (a, b) = (w.seal(b"one"), w.seal(b"two"));
    let mut bad = a.clone();
    bad[4] ^= 1;
    assert!(FrameReader::new(key).feed(&bad).is_err());
    assert!(FrameReader::new(key).feed(&b).is_err()); // wrong counter
    let mut long = vec![0u8; 2];
    long[0] = 0xFF;
    long[1] = 0x7F;
    assert!(FrameReader::new(key).feed(&long).is_err()); // a length above 1024
    let mut r = FrameReader::new(key);
    let mut both = a.clone();
    both.extend(&b);
    assert_eq!(r.feed(&both).unwrap(), b"onetwo");
}

// ---------------------------------------------------------------- setup code and payload

#[test]
fn trivial_setup_codes_are_never_allowed_and_made_ones_are_well_formed() {
    for d in ["00000000", "11111111", "22222222", "33333333", "44444444", "55555555", "66666666", "77777777", "88888888", "99999999", "12345678", "87654321"] {
        assert!(!code_allowed(d), "{d}");
    }
    assert!(code_allowed("03145154") && !code_allowed("0314515") && !code_allowed("0314515x"));
    assert_eq!(format_code("03145154"), "031-45-154");
    let mut seen = HashSet::new();
    for _ in 0..300 {
        let c = new_setup_code();
        assert_eq!(c.len(), 10);
        assert_eq!((c.as_bytes()[3], c.as_bytes()[6]), (b'-', b'-'));
        assert!(code_allowed(&c.replace('-', "")));
        seen.insert(c);
    }
    assert!(seen.len() > 290, "codes are random");
    let id = new_setup_id();
    assert!(id.len() == 4 && id.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_uppercase()));
    let dev = new_device_id();
    assert_eq!(dev.len(), 17);
    assert_eq!(dev.matches(':').count(), 5);
}

#[test]
fn setup_uri_matches_the_known_encoding() {
    // reference values from HAP-python's xhm_uri (version 0, category, flags 2 = IP, 8 digit code, base 36)
    assert_eq!(setup_uri("031-45-154", 2, "HSPN"), "X-HM://0023ISYWYHSPN");
    assert_eq!(setup_uri("031-45-154", 5, "AAAA"), "X-HM://00522H1VMAAAA");
    assert_eq!(setup_uri("111-22-333", 2, "Z9Z9"), "X-HM://0023NJY59Z9Z9");
    assert_eq!(setup_uri("000-00-001", 2, "0000"), "X-HM://0023GXK3L0000");
    assert_eq!(setup_uri("999-99-999", 2, "ABCD"), "X-HM://00254GWLBABCD");
    assert_eq!(setup_uri("031-45-154", 2, "HSPN").len(), 7 + 9 + 4);
    assert_eq!(setup_hash("HSPN", "AA:BB:CC:DD:EE:FF"), "twMu8Q==");
}

#[test]
fn identity_keys_are_stable_and_distinct() {
    let a = Identity::generate();
    let b = Identity::generate();
    assert_ne!(a.ltsk, b.ltsk);
    assert_eq!(a.ltpk(), a.ltpk());
    assert_ne!(a.setup_code, b.setup_code);
}

// ---------------------------------------------------------------- a whole pairing against a mock controller

struct TestHost {
    on: Mutex<bool>,
    saved: Mutex<Vec<Pairing>>,
    saves: AtomicUsize,
}

impl Host for TestHost {
    fn accessories(&self) -> Value {
        json!([{"aid": 1, "services": []}, {"aid": 2, "services": [{"iid": 8, "type": "49", "characteristics": [{"iid": 9, "type": "25", "perms": ["pr", "pw", "ev"], "format": "bool", "value": false}]}]}])
    }
    fn read(&self, aid: u64, iid: u64) -> Option<Value> { (aid == 2 && iid == 9).then(|| json!(*self.on.lock().unwrap())) }
    fn write(&self, aid: u64, iid: u64, v: &Value) -> Result<(), i32> {
        if (aid, iid) != (2, 9) { return Err(-70404) }
        *self.on.lock().unwrap() = v.as_bool().ok_or(-70410)?;
        Ok(())
    }
    fn can_notify(&self, aid: u64, iid: u64) -> bool { (aid, iid) == (2, 9) }
    fn pairings_changed(&self, list: &[Pairing]) {
        *self.saved.lock().unwrap() = list.to_vec();
        self.saves.fetch_add(1, Ordering::SeqCst);
    }
}

const CODE: &str = "031-45-154";

fn start() -> (Arc<Server>, Arc<TestHost>, SocketAddr) {
    let host = Arc::new(TestHost { on: Mutex::new(false), saved: Mutex::new(Vec::new()), saves: AtomicUsize::new(0) });
    let mut id = Identity::generate();
    id.setup_code = CODE.into();
    let server = Server::new(id, Vec::new(), host.clone());
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = l.local_addr().unwrap();
    let s2 = server.clone();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let s3 = s2.clone();
            std::thread::spawn(move || s3.serve(s));
        }
    });
    (server, host, addr)
}

struct Ctl {
    s: TcpStream,
    w: Option<FrameWriter>,
    r: Option<FrameReader>,
    plain: Vec<u8>,
}

impl Ctl {
    fn connect(addr: SocketAddr) -> Ctl {
        let s = TcpStream::connect(addr).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        Ctl { s, w: None, r: None, plain: Vec::new() }
    }

    fn send(&mut self, bytes: &[u8]) {
        let d = match self.w.as_mut() { Some(w) => w.seal(bytes), None => bytes.to_vec() };
        self.s.write_all(&d).unwrap();
    }

    /// The next message from the accessory: (first line, body). `None` when the connection is closed.
    fn message(&mut self) -> Option<(String, Vec<u8>)> {
        loop {
            if let Some(end) = self.plain.windows(4).position(|w| w == b"\r\n\r\n") {
                let head = String::from_utf8_lossy(&self.plain[..end]).to_string();
                let len = head.lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap())).unwrap_or(0);
                if self.plain.len() >= end + 4 + len {
                    let body = self.plain[end + 4..end + 4 + len].to_vec();
                    self.plain.drain(..end + 4 + len);
                    return Some((head.lines().next().unwrap().to_string(), body));
                }
            }
            let mut chunk = [0u8; 4096];
            let n = match self.s.read(&mut chunk) { Ok(0) | Err(_) => return None, Ok(n) => n };
            match self.r.as_mut() { Some(r) => self.plain.extend(r.feed(&chunk[..n]).unwrap()), None => self.plain.extend_from_slice(&chunk[..n]) }
        }
    }

    fn call(&mut self, method: &str, path: &str, ctype: &str, body: &[u8]) -> (String, Vec<u8>) {
        let head = format!("{method} {path} HTTP/1.1\r\nHost: test\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\n\r\n", body.len());
        self.send(&[head.as_bytes(), body].concat());
        self.message().expect("an answer")
    }

    fn tlv(&mut self, path: &str, items: &[(u8, &[u8])]) -> Vec<(u8, Vec<u8>)> {
        let (line, body) = self.call("POST", path, "application/pairing+tlv8", &tlv::encode(items));
        assert!(line.contains("200"), "{line}");
        tlv::decode(&body).unwrap()
    }
}

/// Pair-setup as a controller does it. Returns the controller's long-term key.
fn pair(addr: SocketAddr, code: &str, id: &str) -> Result<SigningKey, u8> {
    let mut c = Ctl::connect(addr);
    let m2 = c.tlv("/pair-setup", &[(tlv::STATE, &[1]), (tlv::METHOD, &[0])]);
    if let Some(e) = tlv::get(&m2, tlv::ERROR) { return Err(e[0]) }
    assert_eq!(tlv::state(&m2), Some(2));
    let (b, salt) = (tlv::get(&m2, tlv::PUBLIC_KEY).unwrap().to_vec(), tlv::get(&m2, tlv::SALT).unwrap().to_vec());
    assert_eq!((b.len(), salt.len()), (384, 16));
    let cl = SrpClient::new(group3072(), sha512, b"Pair-Setup", code.as_bytes(), &rand_bytes::<32>());
    let (m1, m2proof, key) = cl.respond(&salt, &b).unwrap();
    let m4 = c.tlv("/pair-setup", &[(tlv::STATE, &[3]), (tlv::PUBLIC_KEY, &cl.public_a()), (tlv::PROOF, &m1)]);
    if let Some(e) = tlv::get(&m4, tlv::ERROR) { assert_eq!(tlv::state(&m4), Some(4)); return Err(e[0]) }
    assert_eq!(tlv::get(&m4, tlv::PROOF).unwrap(), &m2proof[..]);
    // M5
    let sk = SigningKey::from_bytes(&rand_bytes::<32>());
    let pk = sk.verifying_key().to_bytes();
    let x = hkdf32(&key, b"Pair-Setup-Controller-Sign-Salt", b"Pair-Setup-Controller-Sign-Info");
    let sig = sk.sign(&[&x[..], id.as_bytes(), &pk[..]].concat()).to_bytes();
    let sub = tlv::encode(&[(tlv::IDENTIFIER, id.as_bytes()), (tlv::PUBLIC_KEY, &pk), (tlv::SIGNATURE, &sig)]);
    let ekey = hkdf32(&key, b"Pair-Setup-Encrypt-Salt", b"Pair-Setup-Encrypt-Info");
    let m6 = c.tlv("/pair-setup", &[(tlv::STATE, &[5]), (tlv::ENCRYPTED, &seal(&ekey, nonce_text(b"PS-Msg05"), &[], &sub))]);
    assert_eq!(tlv::state(&m6), Some(6));
    let plain = open(&ekey, nonce_text(b"PS-Msg06"), &[], tlv::get(&m6, tlv::ENCRYPTED).unwrap()).unwrap();
    let sub = tlv::decode(&plain).unwrap();
    // the accessory proves who it is: the signature must verify with the key it names
    let ax = hkdf32(&key, b"Pair-Setup-Accessory-Sign-Salt", b"Pair-Setup-Accessory-Sign-Info");
    let (aid, apk, asig) = (tlv::get(&sub, tlv::IDENTIFIER).unwrap(), tlv::get(&sub, tlv::PUBLIC_KEY).unwrap(), tlv::get(&sub, tlv::SIGNATURE).unwrap());
    assert!(verify_sig(&<[u8; 32]>::try_from(apk).unwrap(), &[&ax[..], aid, apk].concat(), asig));
    Ok(sk)
}

/// Pair-verify; the connection is encrypted afterwards. `Err`: the error code the accessory gave.
fn verified(addr: SocketAddr, id: &str, sk: &SigningKey, acc_ltpk: [u8; 32]) -> Result<Ctl, u8> {
    let mut c = Ctl::connect(addr);
    let secret = rand_bytes::<32>();
    let my_pk = x25519_dalek::x25519(secret, x25519_dalek::X25519_BASEPOINT_BYTES);
    let m2 = c.tlv("/pair-verify", &[(tlv::STATE, &[1]), (tlv::PUBLIC_KEY, &my_pk)]);
    assert_eq!(tlv::state(&m2), Some(2));
    let acc_pk = <[u8; 32]>::try_from(tlv::get(&m2, tlv::PUBLIC_KEY).unwrap()).unwrap();
    let shared = x25519_dalek::x25519(secret, acc_pk);
    let key = hkdf32(&shared, b"Pair-Verify-Encrypt-Salt", b"Pair-Verify-Encrypt-Info");
    let plain = open(&key, nonce_text(b"PV-Msg02"), &[], tlv::get(&m2, tlv::ENCRYPTED).unwrap()).unwrap();
    let sub = tlv::decode(&plain).unwrap();
    assert!(verify_sig(&acc_ltpk, &[&acc_pk[..], tlv::get(&sub, tlv::IDENTIFIER).unwrap(), &my_pk[..]].concat(), tlv::get(&sub, tlv::SIGNATURE).unwrap()));
    let sig = sk.sign(&[&my_pk[..], id.as_bytes(), &acc_pk[..]].concat()).to_bytes();
    let sub = tlv::encode(&[(tlv::IDENTIFIER, id.as_bytes()), (tlv::SIGNATURE, &sig)]);
    let m4 = c.tlv("/pair-verify", &[(tlv::STATE, &[3]), (tlv::ENCRYPTED, &seal(&key, nonce_text(b"PV-Msg03"), &[], &sub))]);
    if let Some(e) = tlv::get(&m4, tlv::ERROR) { return Err(e[0]) }
    assert_eq!(tlv::state(&m4), Some(4));
    c.w = Some(FrameWriter::new(hkdf32(&shared, b"Control-Salt", b"Control-Write-Encryption-Key")));
    c.r = Some(FrameReader::new(hkdf32(&shared, b"Control-Salt", b"Control-Read-Encryption-Key")));
    Ok(c)
}

#[test]
fn a_controller_pairs_verifies_reads_writes_and_gets_events() {
    let (server, host, addr) = start();
    let acc_pk = server.identity().ltpk();
    let id = "AAAAAAAA-0000-4000-8000-000000000001";
    let sk = pair(addr, CODE, id).unwrap();
    assert!(server.is_paired());
    assert_eq!(host.saved.lock().unwrap().len(), 1);
    assert!(host.saved.lock().unwrap()[0].admin);
    // already paired: another pair-setup is refused as unavailable
    assert_eq!(pair(addr, CODE, "other").err(), Some(tlv::ERR_UNAVAILABLE));

    // without pair-verify nothing is shown
    let mut anon = Ctl::connect(addr);
    let (line, _) = anon.call("GET", "/accessories", "", b"");
    assert!(line.contains("470"), "{line}");
    // a controller that is not paired fails pair-verify
    let stranger = SigningKey::from_bytes(&rand_bytes::<32>());
    assert_eq!(verified(addr, "stranger", &stranger, acc_pk).err(), Some(tlv::ERR_AUTH));
    // the wrong key under a known name fails too
    assert_eq!(verified(addr, id, &stranger, acc_pk).err(), Some(tlv::ERR_AUTH));

    let mut c = verified(addr, id, &sk, acc_pk).unwrap();
    let (line, body) = c.call("GET", "/accessories", "", b"");
    assert!(line.contains("200"));
    let v: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(v["accessories"][1]["aid"], 2);

    let (line, body) = c.call("GET", "/characteristics?id=2.9", "", b"");
    assert!(line.contains("200"), "{line}");
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["characteristics"][0]["value"], false);
    let (line, body) = c.call("GET", "/characteristics?id=2.9,9.9", "", b"");
    assert!(line.contains("207"), "{line}");
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["characteristics"][1]["status"], -70409);

    // a read-only or unknown characteristic: multi-status; a switch that cannot be watched: -70406
    let (line, body) = c.call("PUT", "/characteristics", "application/hap+json", br#"{"characteristics":[{"aid":1,"iid":2,"value":true}]}"#);
    assert!(line.contains("207") && String::from_utf8_lossy(&body).contains("-70404"), "{line}");
    let (_, body) = c.call("PUT", "/characteristics", "application/hap+json", br#"{"characteristics":[{"aid":1,"iid":2,"ev":true}]}"#);
    assert!(String::from_utf8_lossy(&body).contains("-70406"));

    // subscribe, then write: the write is 204, and an event follows on a change of the accessory
    let (line, _) = c.call("PUT", "/characteristics", "application/hap+json", br#"{"characteristics":[{"aid":2,"iid":9,"ev":true}]}"#);
    assert!(line.contains("204"), "{line}");
    let (line, _) = c.call("PUT", "/characteristics", "application/hap+json", br#"{"characteristics":[{"aid":2,"iid":9,"value":true}]}"#);
    assert!(line.contains("204"));
    assert!(*host.on.lock().unwrap());
    server.notify(2, 9, json!(false));
    let (line, body) = c.message().expect("an event");
    assert!(line.starts_with("EVENT/1.0 200"), "{line}");
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["characteristics"][0]["value"], false);
    // a characteristic nobody asked for is not sent
    server.notify(1, 2, json!(1));

    // list the pairings
    let l = c.tlv("/pairings", &[(tlv::STATE, &[1]), (tlv::METHOD, &[5])]);
    assert_eq!(tlv::get(&l, tlv::IDENTIFIER).unwrap(), id.as_bytes());
    assert_eq!(tlv::get(&l, tlv::PERMISSIONS).unwrap(), &[1]);
    // add a second controller (a user), list shows both with a separator between them
    let other = SigningKey::from_bytes(&rand_bytes::<32>()).verifying_key().to_bytes();
    let a = c.tlv("/pairings", &[(tlv::STATE, &[1]), (tlv::METHOD, &[3]), (tlv::IDENTIFIER, b"second"), (tlv::PUBLIC_KEY, &other), (tlv::PERMISSIONS, &[0])]);
    assert_eq!(tlv::state(&a), Some(2));
    let l = c.tlv("/pairings", &[(tlv::STATE, &[1]), (tlv::METHOD, &[5])]);
    assert_eq!(l.iter().filter(|(t, _)| *t == tlv::IDENTIFIER).count(), 2);
    assert!(l.iter().any(|(t, _)| *t == tlv::SEPARATOR));
    // the same name with another key is refused
    let a = c.tlv("/pairings", &[(tlv::STATE, &[1]), (tlv::METHOD, &[3]), (tlv::IDENTIFIER, b"second"), (tlv::PUBLIC_KEY, &[1u8; 32]), (tlv::PERMISSIONS, &[0])]);
    assert_eq!(tlv::get(&a, tlv::ERROR).unwrap(), &[tlv::ERR_UNKNOWN]);
    drop(c);
    // remove the only administrator: the bridge is unpaired again, the others go with it
    let mut c = verified(addr, id, &sk, acc_pk).unwrap();
    let r = c.tlv("/pairings", &[(tlv::STATE, &[1]), (tlv::METHOD, &[4]), (tlv::IDENTIFIER, id.as_bytes())]);
    assert_eq!(tlv::state(&r), Some(2));
    assert!(c.message().is_none(), "the connection is closed");
    assert!(!server.is_paired());
    assert!(host.saved.lock().unwrap().is_empty());
    // and pairing works again
    assert!(pair(addr, CODE, id).is_ok());
}

#[test]
fn a_wrong_code_is_counted_and_a_retry_with_the_right_one_works() {
    let (server, _host, addr) = start();
    assert_eq!(pair(addr, "031-45-155", "x").err(), Some(tlv::ERR_AUTH));
    assert_eq!(server.failures.load(Ordering::SeqCst), 1);
    assert!(!server.is_paired());
    assert!(pair(addr, CODE, "x").is_ok());
    assert_eq!(server.failures.load(Ordering::SeqCst), 0);
}

#[test]
fn too_many_wrong_attempts_and_a_second_pairing_at_once_are_refused() {
    let (server, _host, addr) = start();
    let mut a = Ctl::connect(addr);
    let m2 = a.tlv("/pair-setup", &[(tlv::STATE, &[1]), (tlv::METHOD, &[0])]);
    assert_eq!(tlv::state(&m2), Some(2));
    // a second controller starts while the first is in the middle of it
    let mut b = Ctl::connect(addr);
    let r = b.tlv("/pair-setup", &[(tlv::STATE, &[1]), (tlv::METHOD, &[0])]);
    assert_eq!(tlv::get(&r, tlv::ERROR).unwrap(), &[tlv::ERR_BUSY]);
    *server.setup.lock().unwrap() = None;
    server.failures.store(100, Ordering::SeqCst);
    let r = b.tlv("/pair-setup", &[(tlv::STATE, &[1]), (tlv::METHOD, &[0])]);
    assert_eq!(tlv::get(&r, tlv::ERROR).unwrap(), &[tlv::ERR_MAX_TRIES]);
}

#[test]
fn close_all_drops_the_connections_and_pairings_can_be_reset() {
    let (server, host, addr) = start();
    let id = "AAAAAAAA-0000-4000-8000-000000000002";
    let sk = pair(addr, CODE, id).unwrap();
    let mut c = verified(addr, id, &sk, server.identity().ltpk()).unwrap();
    assert_eq!(server.sessions(), 1);
    server.remove_all_pairings();
    assert!(c.message().is_none());
    assert!(!server.is_paired());
    assert!(host.saved.lock().unwrap().is_empty());
    assert_eq!(verified(addr, id, &sk, server.identity().ltpk()).err(), Some(tlv::ERR_AUTH));
    server.close_all();
}

#[test]
fn a_silent_connection_is_closed_but_a_verified_one_may_stay_idle() {
    let (server, _host, addr) = start();
    let id = "AAAAAAAA-0000-4000-8000-000000000003";
    let sk = pair(addr, CODE, id).unwrap();
    let mut idle = verified(addr, id, &sk, server.identity().ltpk()).unwrap();
    // a socket that never says anything is dropped, so it can not take a slot for ever
    let mut silent = TcpStream::connect(addr).unwrap();
    silent.set_read_timeout(Some(Duration::from_secs(UNPAIRED_IDLE.as_secs() + 6))).unwrap();
    let t = Instant::now();
    let mut b = [0u8; 8];
    assert!(matches!(silent.read(&mut b), Ok(0) | Err(_)));
    assert!(t.elapsed() >= UNPAIRED_IDLE - Duration::from_millis(500) && t.elapsed() < UNPAIRED_IDLE + Duration::from_secs(4));
    // the verified session is still there after that time
    let (line, _) = idle.call("GET", "/accessories", "", b"");
    assert!(line.contains("200"), "{line}");
}

#[test]
fn an_unfinished_pair_setup_is_replaced_by_its_connection_and_freed_when_it_closes() {
    let (server, _host, addr) = start();
    let m1 = [(tlv::STATE, &[1u8][..]), (tlv::METHOD, &[0u8][..])];
    let mut a = Ctl::connect(addr);
    assert_eq!(tlv::state(&a.tlv("/pair-setup", &m1)), Some(2));
    // the same connection starts over: not busy
    let again = a.tlv("/pair-setup", &m1);
    assert_eq!(tlv::state(&again), Some(2));
    assert!(tlv::get(&again, tlv::ERROR).is_none());
    // another connection is refused while it is open ...
    let mut b = Ctl::connect(addr);
    assert_eq!(tlv::get(&b.tlv("/pair-setup", &m1), tlv::ERROR).unwrap(), &[tlv::ERR_BUSY]);
    // ... and may go on once it has closed
    drop(a);
    let t = Instant::now();
    while server.setup.lock().unwrap().is_some() && t.elapsed() < Duration::from_secs(5) { std::thread::sleep(Duration::from_millis(20)) }
    assert!(server.setup.lock().unwrap().is_none());
    let r = b.tlv("/pair-setup", &m1);
    assert_eq!(tlv::state(&r), Some(2));
    assert!(tlv::get(&r, tlv::ERROR).is_none());
}

/// The controller waits for the person between M2 and M3: far longer than the limit of a silent connection.
#[test]
fn a_person_may_take_their_time_to_enter_the_code() {
    let (server, _host, addr) = start();
    let mut c = Ctl::connect(addr);
    let m2 = c.tlv("/pair-setup", &[(tlv::STATE, &[1]), (tlv::METHOD, &[0])]);
    let (b, salt) = (tlv::get(&m2, tlv::PUBLIC_KEY).unwrap().to_vec(), tlv::get(&m2, tlv::SALT).unwrap().to_vec());
    std::thread::sleep(UNPAIRED_IDLE + Duration::from_secs(2));
    let cl = SrpClient::new(group3072(), sha512, b"Pair-Setup", CODE.as_bytes(), &rand_bytes::<32>());
    let (m1, m2proof, _) = cl.respond(&salt, &b).unwrap();
    let m4 = c.tlv("/pair-setup", &[(tlv::STATE, &[3]), (tlv::PUBLIC_KEY, &cl.public_a()), (tlv::PROOF, &m1)]);
    assert_eq!(tlv::get(&m4, tlv::PROOF).unwrap(), &m2proof[..]);
    assert_eq!(server.reach(), Reach::Pairing);
}

#[test]
fn an_old_unfinished_pair_setup_does_not_block_a_new_controller() {
    let (server, _host, addr) = start();
    let m1 = [(tlv::STATE, &[1u8][..]), (tlv::METHOD, &[0u8][..])];
    let mut a = Ctl::connect(addr);
    a.tlv("/pair-setup", &m1);
    // as if it had started long ago (skipped on a machine that booted a moment ago)
    let Some(old) = Instant::now().checked_sub(SETUP_TAKEOVER + Duration::from_secs(1)) else { return };
    server.setup.lock().unwrap().as_mut().unwrap().started = old;
    let mut b = Ctl::connect(addr);
    let r = b.tlv("/pair-setup", &m1);
    assert!(tlv::get(&r, tlv::ERROR).is_none());
    assert_eq!(tlv::state(&r), Some(2));
}

#[test]
fn how_far_a_controller_got_is_remembered() {
    let (server, _host, addr) = start();
    assert_eq!(server.reach(), Reach::Nothing);
    let mut c = Ctl::connect(addr);
    let (line, _) = c.call("GET", "/accessories", "", b"");
    assert!(line.contains("470"));
    assert_eq!(server.reach(), Reach::Connected);
    assert_eq!(pair(addr, "031-45-155", "x").err(), Some(tlv::ERR_AUTH));
    assert_eq!(server.reach(), Reach::WrongCode);
    let sk = pair(addr, CODE, "x").unwrap();
    assert_eq!(server.reach(), Reach::Paired);
    let _c = verified(addr, "x", &sk, server.identity().ltpk()).unwrap();
    assert_eq!(server.reach(), Reach::SignedIn);
    server.remove_all_pairings();
    assert_eq!(server.reach(), Reach::Connected);
}

#[test]
fn reads_with_extra_fields_and_timed_writes_are_answered() {
    let (server, host, addr) = start();
    let sk = pair(addr, CODE, "x").unwrap();
    let mut c = verified(addr, "x", &sk, server.identity().ltpk()).unwrap();
    let (line, body) = c.call("GET", "/characteristics?id=2.9&meta=1&perms=1&type=1&ev=1", "", b"");
    assert!(line.contains("200"), "{line}");
    let v: Value = serde_json::from_slice(&body).unwrap();
    let e = &v["characteristics"][0];
    assert_eq!((e["format"].as_str(), e["type"].as_str()), (Some("bool"), Some("25")));
    assert_eq!(e["perms"], json!(["pr", "pw", "ev"]));
    assert_eq!(e["ev"], false);
    assert!(e.get("status").is_none());

    let write: &[u8] = br#"{"characteristics":[{"aid":2,"iid":9,"value":true}],"pid":7}"#;
    // a write with a pid that was never prepared is refused
    let (line, body) = c.call("PUT", "/characteristics", "application/hap+json", write);
    assert!(line.contains("207") && String::from_utf8_lossy(&body).contains("-70410"), "{line}");
    assert!(!*host.on.lock().unwrap());
    let (line, body) = c.call("PUT", "/prepare", "application/hap+json", br#"{"ttl":5000,"pid":7}"#);
    assert!(line.contains("200"), "{line}");
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["status"], 0);
    let (line, _) = c.call("PUT", "/characteristics", "application/hap+json", write);
    assert!(line.contains("204"), "{line}");
    assert!(*host.on.lock().unwrap());
}
