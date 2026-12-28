//! Family rules that must hold in native code: salted PIN hashes, PIN lock-outs, bedtime across
//! midnight, local day numbers and the age rating of a game. Pure functions, no UI.

use sha2::{Digest, Sha256};

const ITER: u32 = 60_000;
pub const PIN_MARK: &str = "set";
/// Stored (and listed) instead of a PIN that could not be brought back by a restore: no PIN opens it, an
/// adult with a PIN has to set a new one.
pub const PIN_LOCKED: &str = "locked";

// ---- PIN hashing (PBKDF2-HMAC-SHA256) ----

fn hmac(key: &[u8], msg: &[u8]) -> [u8; 32] {
    let mut k = [0u8; 64];
    if key.len() > 64 { k[..32].copy_from_slice(&Sha256::digest(key)) } else { k[..key.len()].copy_from_slice(key) }
    let mut inner = Sha256::new();
    inner.update(k.map(|b| b ^ 0x36));
    inner.update(msg);
    let ih = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(k.map(|b| b ^ 0x5c));
    outer.update(ih);
    outer.finalize().into()
}

pub fn pbkdf2(pw: &[u8], salt: &[u8], iter: u32) -> [u8; 32] {
    let mut s = salt.to_vec();
    s.extend_from_slice(&1u32.to_be_bytes());
    let mut u = hmac(pw, &s);
    let mut out = u;
    for _ in 1..iter {
        u = hmac(pw, &u);
        for (o, x) in out.iter_mut().zip(u) { *o ^= x }
    }
    out
}

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 { return None }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

pub fn is_hashed(s: &str) -> bool { s.starts_with("p1$") }

pub fn hash_pin_with(pin: &str, salt: &[u8]) -> String {
    format!("p1${ITER}${}${}", hex(salt), hex(&pbkdf2(pin.as_bytes(), salt, ITER)))
}

pub fn hash_pin(pin: &str) -> String {
    let mut salt = [0u8; 16];
    if getrandom::getrandom(&mut salt).is_err() {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(1);
        salt.copy_from_slice(&Sha256::digest(t.to_le_bytes())[..16]);
    }
    hash_pin_with(pin, &salt)
}

/// A stored value is a salted hash, or (older versions) the PIN itself.
pub fn verify_pin(stored: &str, pin: &str) -> bool {
    if stored == PIN_LOCKED { return false }
    if !is_hashed(stored) { return same(stored.as_bytes(), pin.as_bytes()) }
    let mut p = stored.split('$');
    let (_, it, salt, want) = (p.next(), p.next(), p.next(), p.next());
    let (Some(it), Some(salt), Some(want)) = (it.and_then(|i| i.parse::<u32>().ok()), salt.and_then(unhex), want.and_then(unhex)) else { return false };
    if it == 0 || it > 1_000_000 { return false }
    same(&pbkdf2(pin.as_bytes(), &salt, it), &want)
}

// ---- lock-out after wrong tries ----

/// Seconds to wait after this many wrong tries in a row: nothing for 4, then 30 s, doubling, at most an hour.
pub fn lock_secs(fails: u32) -> u64 {
    if fails < 5 { return 0 }
    (30u64 << (fails - 5).min(7)).min(3600)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Lock { pub fails: u32, pub until: u64 }

impl Lock {
    pub fn parse(s: &str) -> Lock {
        let mut p = s.split(',');
        Lock { fails: p.next().and_then(|x| x.parse().ok()).unwrap_or(0), until: p.next().and_then(|x| x.parse().ok()).unwrap_or(0) }
    }
    pub fn text(&self) -> String { format!("{},{}", self.fails, self.until) }
    /// Seconds left to wait, if locked.
    pub fn wait(&self, now: u64) -> Option<u64> { (self.until > now).then(|| self.until - now) }
    pub fn fail(&mut self, now: u64) { self.fails += 1; self.until = now + lock_secs(self.fails) }
    /// Wrong tries in a row, but only while the last one is at most `window` seconds old (from 5 tries on the
    /// lock-out end tells when the last one was; fewer tries are returned as they are).
    pub fn recent_fails(&self, now: u64, window: u64) -> u32 {
        if self.fails < 5 { return self.fails }
        let last = self.until.saturating_sub(lock_secs(self.fails));
        if now.saturating_sub(last) <= window { self.fails } else { 0 }
    }
}

// ---- time: local day and minute of day ----

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Local { pub day: i64, pub minutes: i32, /// 0 = Monday
    pub weekday: u8 }

pub fn local_from(unix: i64, offset: i64) -> Local {
    let l = unix + offset;
    let day = l.div_euclid(86400);
    Local { day, minutes: (l.rem_euclid(86400) / 60) as i32, weekday: ((day + 3).rem_euclid(7)) as u8 }
}

/// Days since 1970-01-01 for a calendar date.
pub fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}

pub fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + (m <= 2) as i64, m, d)
}

/// "21:30" to minutes of the day.
pub fn parse_hhmm(s: &str) -> Option<i32> {
    let (h, m) = s.trim().split_once(':')?;
    let (h, m): (i32, i32) = (h.parse().ok()?, m.parse().ok()?);
    ((0..24).contains(&h) && (0..60).contains(&m)).then_some(h * 60 + m)
}

pub const WAKE_DEFAULT: i32 = 5 * 60;

/// Minutes until the next bedtime. Zero or negative: it is bedtime now, until `wake` in the morning
/// (the value is minus the minutes since bedtime). Works for a bedtime after midnight: 00:30 at
/// 22:00 is 150 minutes away, at 01:00 it is past.
pub fn bed_left(bed: i32, wake: i32, now: i32) -> i32 {
    let since = (now - bed).rem_euclid(1440);
    let to_wake = (wake - bed).rem_euclid(1440);
    // the span from bedtime to wake-up; a wake-up equal to bedtime means "no morning gap"
    if to_wake > 0 && since < to_wake { -since } else { (bed - now).rem_euclid(1440).max(1) }
}

// ---- age rating ----

/// A rating word of the Steam store to an age: PEGI and USK are numbers, ESRB letters.
pub fn rating_to_age(system: &str, v: &str) -> Option<u8> {
    let v = v.trim().to_ascii_lowercase();
    match system.to_ascii_lowercase().as_str() {
        "esrb" => match v.as_str() { "ec" => Some(3), "e" => Some(6), "e10" | "e10+" => Some(10), "t" => Some(13), "m" => Some(17), "ao" => Some(18), _ => None },
        _ => v.parse::<u8>().ok().filter(|a| *a <= 21),
    }
}

/// What the Steam `appdetails` JSON says: (age, label). PEGI, then USK, then ESRB, then Steam's own required_age.
pub fn age_from_details(data: &serde_json::Value) -> Option<(u8, String)> {
    for (key, name) in [("pegi", "PEGI"), ("usk", "USK"), ("esrb", "ESRB")] {
        if let Some(r) = data["ratings"][key]["rating"].as_str() {
            if let Some(a) = rating_to_age(key, r) { return Some((a, format!("{name} {}", r.to_uppercase()))) }
        }
    }
    let req = data["required_age"].as_u64().or_else(|| data["required_age"].as_str().and_then(|s| s.parse().ok())).unwrap_or(0);
    (req > 0).then(|| (req.min(21) as u8, format!("Age {req}")))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgeCheck { Ok, TooOld, Unknown }

/// `max`: the profile's age limit. `rating`: the game's age if known. `allow_unknown`: the parent's setting.
pub fn age_check(max: Option<u8>, rating: Option<u8>, allow_unknown: bool, allowed_game: bool) -> AgeCheck {
    let Some(max) = max else { return AgeCheck::Ok };
    if allowed_game { return AgeCheck::Ok }
    match rating { Some(a) if a <= max => AgeCheck::Ok, Some(_) => AgeCheck::TooOld, None if allow_unknown => AgeCheck::Ok, None => AgeCheck::Unknown }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pbkdf2_matches_the_rfc_vector() {
        // RFC 7914 (PBKDF2-HMAC-SHA256, "passwd" / "salt", 1 iteration)
        assert_eq!(hex(&pbkdf2(b"passwd", b"salt", 1)), "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc");
    }

    #[test]
    fn pins_are_salted_and_verify() {
        let a = hash_pin("1234");
        let b = hash_pin("1234");
        assert_ne!(a, b);
        assert!(!a.contains("1234") || a.starts_with("p1$"));
        assert!(verify_pin(&a, "1234") && verify_pin(&b, "1234"));
        assert!(!verify_pin(&a, "1235") && !verify_pin(&a, ""));
    }

    #[test]
    fn an_old_plain_pin_still_verifies_until_migrated() {
        assert!(verify_pin("4321", "4321"));
        assert!(!verify_pin("4321", "4320"));
        assert!(!verify_pin("p1$0$zz$zz", "1"));
    }

    #[test]
    fn lock_grows_after_five_wrong_tries() {
        assert_eq!([4, 5, 6, 7, 8].map(lock_secs), [0, 30, 60, 120, 240]);
        assert_eq!(lock_secs(40), 3600);
        let mut l = Lock::default();
        for _ in 0..4 { l.fail(1000) }
        assert_eq!(l.wait(1000), None);
        l.fail(1000);
        assert_eq!(l.wait(1010), Some(20));
        assert_eq!(l.wait(1030), None);
        assert_eq!(Lock::parse(&l.text()), l);
    }

    #[test]
    fn old_wrong_tries_stop_counting() {
        let mut l = Lock::default();
        for _ in 0..4 { l.fail(1000) }
        assert_eq!(l.recent_fails(1000, 600), 4);
        l.fail(1000);
        // during the 30 s wait and a while after it the five still count, later they do not
        assert_eq!(l.recent_fails(1010, 600), 5);
        assert_eq!(l.recent_fails(1600, 600), 5);
        assert_eq!(l.recent_fails(1601, 600), 0);
        // a longer lock-out: the time of the last try is still found
        l.fail(5000);
        assert_eq!(l.recent_fails(5600, 600), 6);
        assert_eq!(l.recent_fails(5601, 600), 0);
    }

    #[test]
    fn bedtime_before_midnight() {
        let (bed, wake) = (21 * 60, WAKE_DEFAULT);
        assert_eq!(bed_left(bed, wake, 20 * 60), 60);
        assert!(bed_left(bed, wake, 21 * 60) <= 0);
        assert!(bed_left(bed, wake, 23 * 60 + 59) <= 0);
        assert!(bed_left(bed, wake, 2 * 60) <= 0);
        assert_eq!(bed_left(bed, wake, 5 * 60), 16 * 60);
        assert_eq!(bed_left(bed, wake, 12 * 60), 9 * 60);
    }

    #[test]
    fn bedtime_after_midnight_counts_from_the_evening() {
        let (bed, wake) = (30, 6 * 60); // 00:30, wake 06:00
        assert_eq!(bed_left(bed, wake, 22 * 60), 150);
        assert_eq!(bed_left(bed, wake, 20 * 60), 270);
        assert_eq!(bed_left(bed, wake, 0), 30);
        assert!(bed_left(bed, wake, 60) <= 0);
        assert!(bed_left(bed, wake, 5 * 60 + 59) <= 0);
        assert!(bed_left(bed, wake, 6 * 60) > 0);
    }

    #[test]
    fn local_day_and_weekday() {
        // 2026-12-14 was a Monday
        let d = days_from_civil(2026, 12, 14);
        let l = local_from(d * 86400 + 23 * 3600, 0);
        assert_eq!((l.day, l.minutes, l.weekday), (d, 23 * 60, 0));
        assert_eq!(civil_from_days(d), (2026, 12, 14));
        // two hours ahead of UTC: 23:00 UTC is already the next day
        let l = local_from(d * 86400 + 23 * 3600, 7200);
        assert_eq!((l.day, l.minutes, l.weekday), (d + 1, 60, 1));
        assert_eq!(parse_hhmm("21:30"), Some(1290));
        assert_eq!(parse_hhmm("25:00"), None);
    }

    #[test]
    fn ratings_become_ages() {
        let v: serde_json::Value = serde_json::json!({ "required_age": "0", "ratings": { "esrb": { "rating": "t" }, "pegi": { "rating": "16" } } });
        assert_eq!(age_from_details(&v), Some((16, "PEGI 16".into())));
        let v = serde_json::json!({ "required_age": 0, "ratings": { "esrb": { "rating": "e10" } } });
        assert_eq!(age_from_details(&v), Some((10, "ESRB E10".into())));
        assert_eq!(age_from_details(&serde_json::json!({ "required_age": 0 })), None);
        assert_eq!(age_from_details(&serde_json::json!({ "required_age": "18" })).map(|x| x.0), Some(18));
    }

    #[test]
    fn age_filter_follows_the_parent_setting() {
        assert_eq!(age_check(None, Some(18), false, false), AgeCheck::Ok);
        assert_eq!(age_check(Some(12), Some(12), false, false), AgeCheck::Ok);
        assert_eq!(age_check(Some(12), Some(16), false, false), AgeCheck::TooOld);
        assert_eq!(age_check(Some(12), Some(16), false, true), AgeCheck::Ok);
        assert_eq!(age_check(Some(12), None, false, false), AgeCheck::Unknown);
        assert_eq!(age_check(Some(12), None, true, false), AgeCheck::Ok);
    }
}
