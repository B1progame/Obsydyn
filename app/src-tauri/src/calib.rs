//! The colour calibration made by eye: the curves, the ICC profile carrying them, and the careful order of
//! storing what was there, changing, asking, and putting back. The systems' own ways are in calibos.rs.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};

/// What the player chose. Every value is held inside limits that cannot make a picture unreadable.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(default)]
pub struct Values {
    /// Above 0 the darkest tones are lifted, below 0 they are pulled down.
    pub black: f32,
    pub white: f32,
    /// Correction exponent per channel (target gamma / the screen's measured gamma).
    pub gamma: [f32; 3],
    /// White balance: a channel can only be turned down.
    pub balance: [f32; 3],
    pub sat: f32,
}
impl Default for Values {
    fn default() -> Self { Values { black: 0.0, white: 1.0, gamma: [1.0; 3], balance: [1.0; 3], sat: 1.0 } }
}
impl Values {
    pub fn clamped(self) -> Values {
        let c = |v: f32, lo: f32, hi: f32, d: f32| if v.is_finite() { v.clamp(lo, hi) } else { d };
        Values {
            black: c(self.black, -0.04, 0.06, 0.0), white: c(self.white, 0.85, 1.0, 1.0),
            gamma: self.gamma.map(|g| c(g, 0.7, 1.4, 1.0)), balance: self.balance.map(|g| c(g, 0.85, 1.0, 1.0)), sat: c(self.sat, 0.8, 1.2, 1.0),
        }
    }
    /// 0..1 in, 0..1 out, for one channel. The same as `curve` in calibcalc.ts.
    pub fn curve(&self, channel: usize, x: f32) -> f32 {
        let v = self.clamped();
        let top = v.white * v.balance[channel];
        let y = x.clamp(0.0, 1.0).powf(v.gamma[channel]);
        let y = if v.black >= 0.0 { v.black + (1.0 - v.black) * y } else { ((y + v.black) / (1.0 + v.black)).max(0.0) };
        (y * top).clamp(0.0, 1.0)
    }
    /// 256 steps for each of red, green and blue, never falling.
    pub fn ramp(&self) -> Vec<u16> {
        (0..3).flat_map(|c| (0..256).map(move |i| (c, i))).map(|(c, i)| (self.curve(c, i as f32 / 255.0) * 65535.0).round() as u16).collect()
    }
    /// The XYZ to XYZ matrix for the saturation (identity at 1).
    pub fn matrix(&self) -> [[f32; 3]; 3] {
        let s = self.clamped().sat;
        const TO_XYZ: [[f32; 3]; 3] = [[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]];
        const TO_RGB: [[f32; 3]; 3] = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]];
        let lum = [0.2126, 0.7152, 0.0722];
        let sat: [[f32; 3]; 3] = std::array::from_fn(|r| std::array::from_fn(|c| (1.0 - s) * lum[c] + if r == c { s } else { 0.0 }));
        let mul = |a: &[[f32; 3]; 3], b: &[[f32; 3]; 3]| -> [[f32; 3]; 3] { std::array::from_fn(|r| std::array::from_fn(|c| (0..3).map(|k| a[r][k] * b[k][c]).sum())) };
        if s == 1.0 { return std::array::from_fn(|r| std::array::from_fn(|c| if r == c { 1.0 } else { 0.0 })) }
        mul(&mul(&TO_XYZ, &sat), &TO_RGB)
    }
}

// ---------------------------------------------------------------------------------------------- the ICC profile
fn fixed(v: f32) -> [u8; 4] { ((v as f64 * 65536.0).round() as i32).to_be_bytes() }
fn xyz(x: f32, y: f32, z: f32) -> Vec<u8> { [b"XYZ \0\0\0\0".to_vec(), fixed(x).to_vec(), fixed(y).to_vec(), fixed(z).to_vec()].concat() }

/// An ICC 2.4 display profile: sRGB primaries, the curves as "vcgt" (colord, KWin, Windows' loader) and as
/// "MHC2" (Windows' hardware pipeline, which also takes the saturation matrix).
pub fn icc(name: &str, v: &Values) -> Vec<u8> {
    let v = v.clamped();
    let ascii: String = name.chars().filter(|c| c.is_ascii_graphic() || *c == ' ').take(60).collect();
    let mut desc = b"desc\0\0\0\0".to_vec();
    desc.extend((ascii.len() as u32 + 1).to_be_bytes());
    desc.extend(ascii.as_bytes());
    desc.extend([0u8; 1 + 4 + 4 + 2 + 1 + 67]);
    let cprt = [b"text\0\0\0\0".to_vec(), b"No copyright, use freely\0".to_vec()].concat();
    let trc = [b"curv\0\0\0\0".to_vec(), 1u32.to_be_bytes().to_vec(), ((2.2f32 * 256.0) as u16).to_be_bytes().to_vec()].concat();
    let ramp = v.ramp();
    let mut vcgt = b"vcgt\0\0\0\0".to_vec();
    vcgt.extend(0u32.to_be_bytes()); // a table
    for n in [3u16, 256, 2] { vcgt.extend(n.to_be_bytes()) }
    for x in &ramp { vcgt.extend(x.to_be_bytes()) }
    let mut mhc = b"MHC2\0\0\0\0".to_vec();
    let (matrix_at, lut_at, lut_len) = (36u32, 36 + 48u32, 8 + 256 * 4u32);
    mhc.extend(256u32.to_be_bytes());
    mhc.extend(fixed(0.05)); // darkest, nits
    mhc.extend(fixed(270.0)); // brightest, nits
    mhc.extend(matrix_at.to_be_bytes());
    for c in 0..3 { mhc.extend((lut_at + c * lut_len).to_be_bytes()) }
    for row in v.matrix() { for x in row { mhc.extend(fixed(x)) } mhc.extend(fixed(0.0)) }
    for c in 0..3 {
        mhc.extend(b"sf32\0\0\0\0");
        for i in 0..256 { mhc.extend(fixed(ramp[c * 256 + i] as f32 / 65535.0)) }
    }
    let tags: [(&[u8; 4], Vec<u8>); 12] = [
        (b"desc", desc), (b"cprt", cprt), (b"wtpt", xyz(0.9505, 1.0, 1.0891)),
        (b"rXYZ", xyz(0.43607, 0.22249, 0.01392)), (b"gXYZ", xyz(0.38515, 0.71687, 0.09710)), (b"bXYZ", xyz(0.14307, 0.06061, 0.71410)),
        (b"rTRC", trc.clone()), (b"gTRC", trc.clone()), (b"bTRC", trc),
        (b"lumi", xyz(0.0, 270.0, 0.0)), (b"vcgt", vcgt), (b"MHC2", mhc),
    ];
    let mut table = (tags.len() as u32).to_be_bytes().to_vec();
    let mut data = Vec::new();
    let start = 128 + 4 + 12 * tags.len();
    for (sig, body) in &tags {
        table.extend(*sig);
        table.extend(((start + data.len()) as u32).to_be_bytes());
        table.extend((body.len() as u32).to_be_bytes());
        data.extend(body);
        while data.len() % 4 != 0 { data.push(0) }
    }
    let mut head = vec![0u8; 128];
    head[0..4].copy_from_slice(&((128 + table.len() + data.len()) as u32).to_be_bytes());
    head[8..12].copy_from_slice(&[2, 0x40, 0, 0]);
    head[12..24].copy_from_slice(b"mntrRGB XYZ ");
    for (i, n) in [2026u16, 1, 1, 0, 0, 0].iter().enumerate() { head[24 + i * 2..26 + i * 2].copy_from_slice(&n.to_be_bytes()) }
    head[36..40].copy_from_slice(b"acsp");
    head[68..80].copy_from_slice(&xyz(0.9642, 1.0, 0.8249)[8..]);
    [head, table, data].concat()
}

fn be32(b: &[u8], at: usize) -> Option<u32> { b.get(at..at + 4).map(|s| u32::from_be_bytes([s[0], s[1], s[2], s[3]])) }

/// The tags of a profile the player brought, after checking size, header and that every tag lies inside it.
pub fn check_icc(b: &[u8]) -> Result<Vec<([u8; 4], usize, usize)>, &'static str> {
    if !(132..=4 * 1024 * 1024).contains(&b.len()) { return Err("size") }
    if be32(b, 0) != Some(b.len() as u32) || &b[36..40] != b"acsp" { return Err("header") }
    if &b[12..16] != b"mntr" || &b[16..20] != b"RGB " { return Err("not a screen profile") }
    let n = be32(b, 128).unwrap_or(0) as usize;
    if n == 0 || n > 200 || 132 + n * 12 > b.len() { return Err("tags") }
    (0..n).map(|i| {
        let at = 132 + i * 12;
        let (off, len) = (be32(b, at + 4).ok_or("tags")? as usize, be32(b, at + 8).ok_or("tags")? as usize);
        if off < 132 + n * 12 || len == 0 || off.checked_add(len).is_none_or(|end| end > b.len()) { return Err("tags") }
        Ok(([b[at], b[at + 1], b[at + 2], b[at + 3]], off, len))
    }).collect()
}

/// The curve table of a profile (256 steps each), if it has one of the usual 3-channel 16-bit kind.
pub fn vcgt(b: &[u8]) -> Option<Vec<u16>> {
    let (_, off, len) = check_icc(b).ok()?.into_iter().find(|t| &t.0 == b"vcgt")?;
    let t = &b[off..off + len];
    let n16 = |at: usize| t.get(at..at + 2).map(|s| u16::from_be_bytes([s[0], s[1]]));
    if be32(t, 8)? != 0 || n16(12)? != 3 || n16(16)? != 2 { return None }
    let n = n16(14)? as usize;
    if !(2..=4096).contains(&n) || t.len() < 18 + n * 6 { return None }
    Some((0..3).flat_map(|c| (0..256).map(move |i| (c, i))).map(|(c, i)| n16(18 + (c * n + i * (n - 1) / 255) * 2).unwrap_or(0)).collect())
}

/// Whether curves leave the picture readable: white stays bright, black stays dark.
pub fn readable(ramp: &[u16]) -> bool {
    ramp.len() == 768 && (0..3).all(|c| {
        let r = &ramp[c * 256..(c + 1) * 256];
        r[0] < 9000 && r[255] > 45000 && r[128] > 8000 && r[128] < 58000 && r.windows(2).all(|w| w[1] >= w[0])
    })
}

// ------------------------------------------------------------------------------------------- what is kept
/// How one display was changed, and what was there before. Written down before anything is touched.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Record {
    pub name: String,
    pub method: String,
    pub values: Values,
    /// The system's own description of the state before (calibos.rs); given back unchanged.
    pub previous: serde_json::Value,
    /// What the system needs to take our change away again.
    pub applied: serde_json::Value,
    /// Not yet kept by the player: put back after 15 seconds, and at the next start.
    pub pending: bool,
    /// Which try this was; the 15 second timer of an older one must not touch it.
    #[serde(default)]
    pub attempt: u64,
    /// Taken off the screen for a moment (the calibrator measures without it); put on again when it closes.
    #[serde(default)]
    pub off: bool,
    /// The kept calibration a try replaced: where a try that is not kept goes back to.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<Box<Record>>,
}
pub type Store = BTreeMap<String, Record>;

/// One system way to change a display.
pub trait Screen {
    fn read(&mut self, display: &str, method: &str) -> Result<serde_json::Value, String>;
    fn apply(&mut self, display: &str, method: &str, name: &str, profile: &[u8]) -> Result<serde_json::Value, String>;
    fn restore(&mut self, display: &str, method: &str, previous: &serde_json::Value, applied: &serde_json::Value) -> Result<(), String>;
    /// The display is not there any more and Obsydyn is being removed: take away what can be taken without it.
    fn forget(&mut self, _display: &str, _method: &str, _applied: &serde_json::Value) -> Result<(), String> { Ok(()) }
}

pub fn load(file: &Path) -> Store { std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default() }
fn save(file: &Path, s: &Store) -> Result<(), String> {
    if let Some(d) = file.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())? }
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, file).map_err(|e| e.to_string())
}

/// The profile of one try, kept beside the notes so that it can be put on again.
fn profile_file(file: &Path, attempt: u64) -> std::path::PathBuf { file.with_file_name(format!("calib-{attempt}.icc")) }

/// Changes one display, to be kept or it goes back. `previous` stays the player's own state. Returns the try's number.
#[allow(clippy::too_many_arguments)]
pub fn apply(screen: &mut dyn Screen, file: &Path, display: &str, method: &str, name: &str, values: Values, profile: &[u8]) -> Result<u64, String> {
    static LAST: AtomicU64 = AtomicU64::new(0);
    check_icc(profile)?;
    if vcgt(profile).is_some_and(|r| !readable(&r)) { return Err("unreadable".into()) }
    // our own earlier change goes first, so that what is remembered is the player's own state
    let mut before = None;
    if let Some(mut old) = load(file).remove(display) {
        if !old.off { screen.restore(display, &old.method, &old.previous, &old.applied)?; }
        before = if old.pending { old.before.take() } else { old.off = true; Some(Box::new(old.clone())) };
        if old.pending { let _ = std::fs::remove_file(profile_file(file, old.attempt)); }
    }
    let previous = screen.read(display, method)?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    // in one step, so that two tries at the same moment never share a number
    let attempt = now.max(LAST.fetch_update(SeqCst, SeqCst, |last| Some(now.max(last + 1))).map_or(0, |last| last + 1));
    let mut s = load(file);
    let mut r = Record { name: name.into(), method: method.into(), values: values.clamped(), previous, applied: serde_json::Value::Null, pending: true, attempt, off: false, before };
    s.insert(display.into(), r.clone());
    save(file, &s)?;
    std::fs::write(profile_file(file, attempt), profile).map_err(|e| e.to_string())?;
    match screen.apply(display, method, name, profile) {
        Ok(done) => { r.applied = done; s.insert(display.into(), r); save(file, &s).map(|_| attempt) }
        Err(e) => { let _ = remove(screen, file, display); Err(e) }
    }
}

/// The 15 seconds of one try are over.
pub fn expire(screen: &mut dyn Screen, file: &Path, display: &str, attempt: u64) {
    if load(file).get(display).is_some_and(|r| r.pending && r.attempt == attempt) { let _ = remove(screen, file, display); }
}

pub fn keep(file: &Path, display: &str) -> Result<(), String> {
    let mut s = load(file);
    let r = s.get_mut(display).ok_or("nothing to keep")?;
    r.pending = false;
    if let Some(old) = r.before.take() { let _ = std::fs::remove_file(profile_file(file, old.attempt)); }
    save(file, &s)
}

/// Puts back exactly what was there; a try that was not kept ends at the kept calibration it replaced.
/// The note stays if the system refused, to try again later.
pub fn remove(screen: &mut dyn Screen, file: &Path, display: &str) -> Result<(), String> {
    let mut s = load(file);
    let Some(mut r) = s.remove(display) else { return Ok(()) };
    if !r.off { screen.restore(display, &r.method, &r.previous, &r.applied)?; }
    let _ = std::fs::remove_file(profile_file(file, r.attempt));
    match r.before.take().filter(|_| r.pending) {
        Some(old) => { s.insert(display.into(), *old); save(file, &s)?; resume(screen, file, display) }
        None => save(file, &s),
    }
}

/// Takes the kept calibration off for a moment; `resume` puts it on again.
pub fn suspend(screen: &mut dyn Screen, file: &Path, display: &str) -> Result<(), String> {
    if load(file).get(display).is_some_and(|r| r.pending) { remove(screen, file, display)? }
    let mut s = load(file);
    let Some(r) = s.get_mut(display).filter(|r| !r.off) else { return Ok(()) };
    screen.restore(display, &r.method, &r.previous, &r.applied)?;
    r.off = true;
    save(file, &s)
}

pub fn resume(screen: &mut dyn Screen, file: &Path, display: &str) -> Result<(), String> {
    let mut s = load(file);
    let Some(r) = s.get_mut(display).filter(|r| r.off) else { return Ok(()) };
    let profile = std::fs::read(profile_file(file, r.attempt)).map_err(|e| e.to_string())?;
    r.applied = screen.apply(display, &r.method, &r.name, &profile)?;
    r.off = false;
    save(file, &s)
}

/// At the start (after a crash): what was not kept goes back and what was taken off for a moment comes back.
/// With `all` (uninstalling) everything goes, also for a screen that is not there any more.
pub fn sweep(screen: &mut dyn Screen, file: &Path, all: bool) {
    for (display, r) in load(file) {
        if !all {
            let _ = if r.pending { remove(screen, file, &display) } else { resume(screen, file, &display) };
            continue;
        }
        if !r.off && screen.restore(&display, &r.method, &r.previous, &r.applied).is_err() && screen.forget(&display, &r.method, &r.applied).is_err() { continue }
        for a in std::iter::once(r.attempt).chain(r.before.map(|b| b.attempt)) { let _ = std::fs::remove_file(profile_file(file, a)); }
        let mut s = load(file);
        s.remove(&display);
        let _ = save(file, &s);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[derive(Default)]
    struct Fake { state: BTreeMap<String, String>, fail: bool, gone: bool, forgotten: Vec<String> }
    impl Screen for Fake {
        fn read(&mut self, d: &str, _: &str) -> Result<Value, String> { Ok(json!(self.state.get(d).cloned().unwrap_or("factory".into()))) }
        fn apply(&mut self, d: &str, m: &str, name: &str, _: &[u8]) -> Result<Value, String> {
            if self.fail { return Err("refused".into()) }
            self.state.insert(d.into(), name.into());
            // the gamma ramp leaves nothing that tells one change from the next
            Ok(if m == "ramp" { json!({}) } else { json!(name) })
        }
        fn restore(&mut self, d: &str, _: &str, previous: &Value, _: &Value) -> Result<(), String> {
            if self.gone { return Err("not connected".into()) }
            self.state.insert(d.into(), previous.as_str().unwrap_or("").into()); Ok(())
        }
        fn forget(&mut self, d: &str, _: &str, _: &Value) -> Result<(), String> { self.forgotten.push(d.into()); Ok(()) }
    }
    fn file(n: &str) -> std::path::PathBuf {
        let f = std::env::temp_dir().join(format!("obsydyn-calib-{n}-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&f);
        f
    }
    #[test]
    fn an_old_timer_never_undoes_a_newer_attempt() {
        let (mut s, f) = (Fake::default(), file("stale"));
        let ramp = |s: &mut Fake, f: &std::path::Path, n: &str| { apply(s, f, "d1", "ramp", n, Values::default(), &icc(n, &Values::default())).unwrap() };
        let first = ramp(&mut s, &f, "one");
        remove(&mut s, &f, "d1").unwrap();
        let second = ramp(&mut s, &f, "two");
        expire(&mut s, &f, "d1", first);
        assert_eq!(s.state["d1"], "two");
        expire(&mut s, &f, "d1", second);
        assert_eq!(s.state["d1"], "factory");
    }

    #[test]
    fn start_then_close_leaves_the_kept_calibration() {
        let (mut s, f) = (Fake::default(), file("kept"));
        put(&mut s, &f, "mine").unwrap();
        keep(&f, "d1").unwrap();
        suspend(&mut s, &f, "d1").unwrap();
        assert_eq!(s.state["d1"], "factory", "measured without the old one");
        resume(&mut s, &f, "d1").unwrap();
        assert_eq!(s.state["d1"], "mine");
        assert!(!load(&f)["d1"].pending);
        // a new attempt that is put back ends at the kept one too, also after a crash
        suspend(&mut s, &f, "d1").unwrap();
        put(&mut s, &f, "new").unwrap();
        sweep(&mut s, &f, false);
        assert_eq!(s.state["d1"], "mine");
        // and uninstalling takes everything back
        sweep(&mut s, &f, true);
        assert_eq!(s.state["d1"], "factory");
        assert!(load(&f).is_empty());
    }

    #[test]
    fn uninstalling_cleans_up_for_an_unplugged_screen() {
        let (mut s, f) = (Fake::default(), file("gone"));
        put(&mut s, &f, "mine").unwrap();
        keep(&f, "d1").unwrap();
        s.gone = true;
        sweep(&mut s, &f, true);
        assert_eq!(s.forgotten, ["d1"]);
        assert!(load(&f).is_empty());
    }

    fn put(s: &mut Fake, f: &Path, name: &str) -> Result<(), String> { apply(s, f, "d1", "profile", name, Values::default(), &icc(name, &Values::default())).map(|_| ()) }

    #[test]
    fn no_choice_can_make_the_picture_unreadable() {
        let n = f32::NAN;
        for v in [Values::default(), Values { black: 9.0, white: -1.0, gamma: [0.0, 99.0, n], balance: [0.0, n, 5.0], sat: -3.0 }, Values { black: -9.0, white: n, gamma: [1.4; 3], balance: [0.85; 3], sat: n }, Values { black: 0.06, white: 0.85, gamma: [0.7; 3], balance: [0.85; 3], sat: 1.2 }] {
            assert!(readable(&v.ramp()), "{v:?}");
        }
        let id = Values::default().ramp();
        assert!((0..256).all(|i| (i32::from(id[i]) - i as i32 * 257).abs() <= 1));
        let mut black = vec![0u16; 768];
        assert!(!readable(&black));
        black.iter_mut().for_each(|x| *x = 65535);
        assert!(!readable(&black));
    }

    #[test]
    fn the_profile_reads_back() {
        let v = Values { black: 0.02, white: 0.95, gamma: [1.1, 1.0, 0.9], balance: [1.0, 0.97, 0.9], sat: 1.1 };
        let p = icc("Obsydyn living room", &v);
        let tags = check_icc(&p).unwrap();
        assert_eq!(tags.len(), 12);
        assert_eq!(vcgt(&p).unwrap(), v.ramp());
        let (_, off, len) = *tags.iter().find(|t| &t.0 == b"MHC2").unwrap();
        let m = &p[off..off + len];
        assert_eq!(be32(m, 8), Some(256));
        let (mat, red) = (be32(m, 20).unwrap() as usize, be32(m, 24).unwrap() as usize);
        assert_eq!(&m[red..red + 4], b"sf32");
        let fx = |at: usize| be32(m, at).unwrap() as i32 as f32 / 65536.0;
        assert!((fx(red + 8 + 255 * 4) - v.curve(0, 1.0)).abs() < 0.001);
        assert!((fx(mat) - v.matrix()[0][0]).abs() < 0.001 && fx(mat + 12) == 0.0);
        // grey stays grey through the saturation matrix
        let white = [0.9505f32, 1.0, 1.089];
        for row in 0..3 { assert!(((0..3).map(|c| v.matrix()[row][c] * white[c]).sum::<f32>() - white[row]).abs() < 0.003) }
        assert_eq!(Values::default().matrix()[0], [1.0, 0.0, 0.0]);
    }

    /// Windows' own colour system opens the file and finds it valid (nothing is installed or applied).
    #[cfg(windows)]
    #[test]
    fn windows_accepts_the_profile() {
        let f = std::env::temp_dir().join(format!("obsydyn-check-{}.icm", std::process::id()));
        std::fs::write(&f, icc("Obsydyn check", &Values::default())).unwrap();
        assert!(crate::calibos::windows_reads(&f));
        std::fs::write(&f, b"not a profile").unwrap();
        assert!(!crate::calibos::windows_reads(&f));
        let _ = std::fs::remove_file(f);
    }

    #[test]
    fn foreign_profiles_are_checked_strictly() {
        let good = icc("x", &Values::default());
        assert!(check_icc(&good).is_ok());
        assert!(check_icc(&good[..100]).is_err());
        assert!(check_icc(&good[..good.len() - 1]).is_err());
        let mut b = good.clone(); b[36] = 0; assert!(check_icc(&b).is_err());
        let mut b = good.clone(); b[128..132].copy_from_slice(&u32::MAX.to_be_bytes()); assert!(check_icc(&b).is_err());
        let mut b = good.clone(); b[136..140].copy_from_slice(&u32::MAX.to_be_bytes()); assert!(check_icc(&b).is_err());
        let mut b = good.clone(); b[12..16].copy_from_slice(b"prtr"); assert!(check_icc(&b).is_err());
        assert!(check_icc(&vec![0; 5 * 1024 * 1024]).is_err());
    }

    #[test]
    fn what_was_there_is_stored_first_and_comes_back() {
        let (f, mut s) = (file("a"), Fake { state: BTreeMap::new(), fail: false, ..Default::default() });
        s.state.insert("d1".into(), "maker".into());
        put(&mut s, &f, "one").unwrap();
        assert!(load(&f)["d1"].pending);
        keep(&f, "d1").unwrap();
        // a second calibration still remembers the maker's state, not our first one
        put(&mut s, &f, "two").unwrap();
        keep(&f, "d1").unwrap();
        remove(&mut s, &f, "d1").unwrap();
        assert_eq!(s.state["d1"], "maker");
        assert!(load(&f).is_empty());
    }

    #[test]
    fn not_kept_or_refused_goes_back() {
        let (f, mut s) = (file("b"), Fake { state: BTreeMap::new(), fail: false, ..Default::default() });
        put(&mut s, &f, "one").unwrap();
        sweep(&mut s, &f, false); // the next start after a crash
        assert_eq!(s.state["d1"], "factory");
        put(&mut s, &f, "one").unwrap();
        keep(&f, "d1").unwrap();
        sweep(&mut s, &f, false);
        assert_eq!(s.state["d1"], "one");
        sweep(&mut s, &f, true); // uninstalling
        assert_eq!(s.state["d1"], "factory");
        s.fail = true;
        assert!(put(&mut s, &f, "two").is_err());
        assert!(load(&f).is_empty() && s.state["d1"] == "factory");
    }
}
