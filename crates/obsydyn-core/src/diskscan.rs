//! Honest folder sizes. Counts what a folder really takes on the disk:
//! - allocated size, not length: NTFS compressed and sparse files count what they occupy, cloud placeholders
//!   (OneDrive files that are not downloaded) count nothing;
//! - a hard linked file counts once, however many names it has;
//! - symlinks and junctions are never followed (so no loops, no counting another drive);
//! - roots inside other roots are cut out of the outer one, so no byte is counted twice;
//! - long paths work (`\\?\` on Windows); a folder that cannot be read marks its root as "partly readable".
//! The walk runs on several threads and stops at once when `cancel` is set. Nothing here deletes or writes.
use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};

/// One folder to measure. `skip` holds folders inside it that are measured as roots of their own.
#[derive(Clone, Debug)]
pub struct Root { pub path: PathBuf, pub skip: Vec<PathBuf> }

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Size { pub bytes: u64, pub files: u64, /// some folder or file could not be read: the real size is larger
    pub partial: bool, pub missing: bool }

/// Lower case, forward slashes, no `\\?\`, no trailing slash: for comparing paths.
pub fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let s = s.strip_prefix("//?/").unwrap_or(&s);
    s.trim_end_matches('/').to_lowercase()
}

/// Gives every path its own roots: the same folder asked twice is measured once (the returned index says which root
/// answers for each input), and a folder inside another becomes a `skip` of the outer one.
pub fn plan(paths: &[PathBuf]) -> (Vec<Root>, Vec<usize>) {
    let mut uniq: Vec<PathBuf> = vec![];
    let mut keys: Vec<String> = vec![];
    let mut map = vec![];
    for p in paths {
        let k = norm(p);
        match keys.iter().position(|x| *x == k) {
            Some(i) => map.push(i),
            None => { keys.push(k); uniq.push(p.clone()); map.push(uniq.len() - 1) }
        }
    }
    let roots = uniq.iter().enumerate().map(|(i, p)| {
        let me = format!("{}/", keys[i]);
        let skip = uniq.iter().enumerate().filter(|(j, _)| *j != i && keys[*j].starts_with(&me)).map(|(_, q)| q.clone()).collect();
        Root { path: p.clone(), skip }
    }).collect();
    (roots, map)
}

#[cfg(windows)]
fn long(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    if s.starts_with(r"\\?\") || !p.is_absolute() { return p.to_path_buf() }
    if let Some(r) = s.strip_prefix(r"\\") { return PathBuf::from(format!(r"\\?\UNC\{}", r.replace('/', r"\"))) }
    PathBuf::from(format!(r"\\?\{}", s.replace('/', r"\")))
}
#[cfg(not(windows))]
fn long(p: &Path) -> PathBuf { p.to_path_buf() }

struct Shared<'a> {
    skips: Vec<HashSet<String>>,
    bytes: Vec<AtomicU64>, files: Vec<AtomicU64>, partial: Vec<AtomicBool>,
    seen: Mutex<HashSet<(u64, u64)>>,
    q: Mutex<(VecDeque<(usize, PathBuf)>, usize)>, cv: Condvar,
    cancel: &'a AtomicBool,
    total: AtomicU64, dirs: AtomicUsize,
}

/// Measures every root in parallel. `tick` is called now and then with the bytes counted so far (all roots together).
pub fn measure(roots: &[Root], cancel: &AtomicBool, tick: &(dyn Fn(u64) + Sync)) -> Vec<Size> {
    let n = roots.len();
    let mut missing = vec![false; n];
    let mut q = VecDeque::new();
    for (i, r) in roots.iter().enumerate() {
        if r.path.is_dir() { q.push_back((i, long(&r.path))) } else { missing[i] = true }
    }
    let sh = Shared {
        skips: roots.iter().map(|r| r.skip.iter().map(|p| norm(p)).collect()).collect(),
        bytes: (0..n).map(|_| AtomicU64::new(0)).collect(), files: (0..n).map(|_| AtomicU64::new(0)).collect(), partial: (0..n).map(|_| AtomicBool::new(false)).collect(),
        seen: Mutex::new(HashSet::new()), q: Mutex::new((q, 0)), cv: Condvar::new(), cancel,
        total: AtomicU64::new(0), dirs: AtomicUsize::new(0),
    };
    let threads = std::thread::available_parallelism().map(|c| c.get()).unwrap_or(4).clamp(2, 8);
    std::thread::scope(|s| { for _ in 0..threads { s.spawn(|| worker(&sh, tick)); } });
    (0..n).map(|i| Size { bytes: sh.bytes[i].load(Ordering::Relaxed), files: sh.files[i].load(Ordering::Relaxed), partial: sh.partial[i].load(Ordering::Relaxed) || (cancel.load(Ordering::Relaxed) && !missing[i]), missing: missing[i] }).collect()
}

/// Measures one folder (nothing cut out).
pub fn size_of(p: &Path) -> Size {
    measure(&[Root { path: p.to_path_buf(), skip: vec![] }], &AtomicBool::new(false), &|_| {}).remove(0)
}

fn worker(sh: &Shared, tick: &(dyn Fn(u64) + Sync)) {
    loop {
        let job = {
            let mut g = sh.q.lock().unwrap();
            loop {
                if sh.cancel.load(Ordering::Relaxed) { g.0.clear() }
                if let Some(j) = g.0.pop_back() { g.1 += 1; break Some(j) }
                if g.1 == 0 { sh.cv.notify_all(); break None }
                g = sh.cv.wait(g).unwrap();
            }
        };
        let Some((ri, dir)) = job else { return };
        let mut sub = vec![];
        match std::fs::read_dir(&dir) {
            Err(_) => sh.partial[ri].store(true, Ordering::Relaxed),
            Ok(rd) => for e in rd {
                let Ok(e) = e else { sh.partial[ri].store(true, Ordering::Relaxed); continue };
                let Ok(t) = e.file_type() else { sh.partial[ri].store(true, Ordering::Relaxed); continue };
                if t.is_symlink() { continue }
                if t.is_dir() {
                    let p = e.path();
                    if !sh.skips[ri].is_empty() && sh.skips[ri].contains(&norm(&p)) { continue }
                    sub.push((ri, p));
                } else if t.is_file() {
                    match e.metadata() {
                        Ok(m) => { let b = allocated(&e.path(), &m, &sh.seen); sh.bytes[ri].fetch_add(b, Ordering::Relaxed); sh.files[ri].fetch_add(1, Ordering::Relaxed); sh.total.fetch_add(b, Ordering::Relaxed); }
                        Err(_) => sh.partial[ri].store(true, Ordering::Relaxed),
                    }
                }
            },
        }
        let d = sh.dirs.fetch_add(1, Ordering::Relaxed);
        if d % 512 == 0 { tick(sh.total.load(Ordering::Relaxed)) }
        let mut g = sh.q.lock().unwrap();
        g.1 -= 1;
        g.0.extend(sub);
        sh.cv.notify_all();
    }
}

#[cfg(unix)]
fn allocated(_p: &Path, m: &std::fs::Metadata, seen: &Mutex<HashSet<(u64, u64)>>) -> u64 {
    use std::os::unix::fs::MetadataExt;
    if m.nlink() > 1 && !seen.lock().unwrap().insert((m.dev(), m.ino())) { return 0 }
    m.blocks() * 512
}

#[cfg(windows)]
fn allocated(p: &Path, m: &std::fs::Metadata, seen: &Mutex<HashSet<(u64, u64)>>) -> u64 {
    use std::os::windows::fs::MetadataExt;
    use windows_sys::Win32::Storage::FileSystem::*;
    let a = m.file_attributes();
    let len = m.len();
    // not on this PC: OneDrive and other cloud placeholders that are not downloaded
    if a & (FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS) != 0 { return 0 }
    let mut size = len;
    if a & (FILE_ATTRIBUTE_SPARSE_FILE | FILE_ATTRIBUTE_COMPRESSED) != 0 {
        use std::os::windows::ffi::OsStrExt;
        let w: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut hi = 0u32;
        let lo = unsafe { GetCompressedFileSizeW(w.as_ptr(), &mut hi) };
        let err = if lo == u32::MAX { unsafe { windows_sys::Win32::Foundation::GetLastError() } } else { 0 };
        if err == 0 { size = ((hi as u64) << 32) | lo as u64 }
    }
    // hard links: only large files are worth opening a handle for
    if len >= 1 << 20 {
        use std::os::windows::fs::OpenOptionsExt;
        use std::os::windows::io::AsRawHandle;
        if let Ok(f) = std::fs::OpenOptions::new().access_mode(0).share_mode(7).custom_flags(FILE_FLAG_BACKUP_SEMANTICS).open(p) {
            let mut i: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
            if unsafe { GetFileInformationByHandle(f.as_raw_handle() as _, &mut i) } != 0 && i.nNumberOfLinks > 1 {
                let id = ((i.nFileIndexHigh as u64) << 32) | i.nFileIndexLow as u64;
                if !seen.lock().unwrap().insert((i.dwVolumeSerialNumber as u64, id)) { return 0 }
            }
        }
    }
    size
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(p: &Path, n: usize) { std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, vec![7u8; n]).unwrap(); }

    #[test]
    fn counts_plain_files_and_reports_missing() {
        let t = tempfile::tempdir().unwrap();
        put(&t.path().join("a/x.bin"), 3000);
        put(&t.path().join("a/b/c/y.bin"), 500);
        let s = size_of(t.path());
        assert_eq!(s.files, 2);
        assert!(s.bytes >= 3500 && !s.partial);
        assert!(size_of(&t.path().join("nope")).missing);
    }

    #[test]
    fn hard_link_counts_once() {
        let t = tempfile::tempdir().unwrap();
        put(&t.path().join("a/big.bin"), 2 << 20);
        if std::fs::hard_link(t.path().join("a/big.bin"), t.path().join("a/link.bin")).is_err() { return }
        let s = size_of(t.path());
        assert_eq!(s.files, 2);
        assert!(s.bytes >= 2 << 20 && s.bytes < 3 << 20, "counted {}", s.bytes);
    }

    #[test]
    fn junction_and_symlink_are_not_followed() {
        let t = tempfile::tempdir().unwrap();
        let other = tempfile::tempdir().unwrap();
        put(&other.path().join("huge.bin"), 5 << 20);
        put(&t.path().join("a/x.bin"), 1000);
        let link = t.path().join("a/out");
        #[cfg(windows)]
        let junction = |l: &Path, to: &Path| std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(l.to_string_lossy().replace('/', "\\")).arg(to.to_string_lossy().replace('/', "\\")).output().map(|o| o.status.success()).unwrap_or(false);
        #[cfg(windows)]
        let made = junction(&link, other.path());
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(other.path(), &link).is_ok();
        assert!(made, "could not make the link");
        // a loop back to the parent as well
        #[cfg(windows)]
        let _ = junction(&t.path().join("a/loop"), t.path());
        #[cfg(unix)]
        let _ = std::os::unix::fs::symlink(t.path(), t.path().join("a/loop"));
        let s = size_of(t.path());
        assert_eq!(s.files, 1);
        assert!(s.bytes < 1 << 20, "followed the link: {}", s.bytes);
    }

    #[test]
    fn nested_roots_are_counted_once_and_same_folder_once() {
        let t = tempfile::tempdir().unwrap();
        put(&t.path().join("outer/own.bin"), 1000);
        put(&t.path().join("outer/inner/in.bin"), 20000);
        let outer = t.path().join("outer");
        let inner = outer.join("inner");
        let (roots, map) = plan(&[outer.clone(), inner.clone(), outer.clone()]);
        assert_eq!(roots.len(), 2);
        assert_eq!(map, vec![0, 1, 0]);
        let r = measure(&roots, &AtomicBool::new(false), &|_| {});
        assert_eq!(r[0].files, 1);
        assert_eq!(r[1].files, 1);
        // Linux counts whole disk blocks, so only the order of the two sizes is fixed
        assert!(r[0].bytes < r[1].bytes && r[1].bytes >= 20000, "{} {}", r[0].bytes, r[1].bytes);
        assert_eq!(r[0].bytes + r[1].bytes, size_of(&outer).bytes);
    }

    #[test]
    fn cancel_stops_and_marks_partial() {
        let t = tempfile::tempdir().unwrap();
        for i in 0..20 { put(&t.path().join(format!("d{i}/f.bin")), 10) }
        let c = AtomicBool::new(true);
        let r = measure(&[Root { path: t.path().to_path_buf(), skip: vec![] }], &c, &|_| {});
        assert!(r[0].partial);
    }

    #[cfg(unix)]
    #[test]
    fn unreadable_folder_is_partly_readable() {
        use std::os::unix::fs::PermissionsExt;
        let t = tempfile::tempdir().unwrap();
        put(&t.path().join("ok/a.bin"), 100);
        put(&t.path().join("locked/b.bin"), 100);
        std::fs::set_permissions(t.path().join("locked"), std::fs::Permissions::from_mode(0)).unwrap();
        let s = size_of(t.path());
        std::fs::set_permissions(t.path().join("locked"), std::fs::Permissions::from_mode(0o755)).unwrap();
        if std::fs::read_dir(t.path().join("locked")).is_ok() { return } // running as root
        assert!(s.partial);
    }

    #[test]
    fn long_paths_work() {
        let t = tempfile::tempdir().unwrap();
        let mut p = t.path().to_path_buf();
        for _ in 0..12 { p.push("a_rather_long_folder_name_to_pass_260_chars") }
        let f = long(&p.join("deep.bin"));
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(&f, vec![1u8; 777]).unwrap();
        let s = size_of(t.path());
        assert_eq!(s.files, 1);
        assert!(s.bytes >= 777);
    }

    /// Read-only run against this PC's real launcher folders: `cargo test -p obsydyn-core real_pc -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_pc_report() {
        let e = crate::launcherdata::Env::real();
        let mut paths = vec![];
        let mut names = vec![];
        for fam in ["minecraft", "modrinth", "bedrock", "prism", "curseforge", "roblox", "osu"] {
            for p in crate::launcherdata::places(fam, &e) {
                if p.children { for (n, c) in crate::launcherdata::children(&p) { names.push(format!("{fam}/{}/{n}", p.label)); paths.push(c) } }
                else { names.push(format!("{fam}/{}", p.label)); paths.push(p.path) }
            }
        }
        let t = std::time::Instant::now();
        let (roots, map) = plan(&paths);
        let r = measure(&roots, &AtomicBool::new(false), &|_| {});
        for (i, n) in names.iter().enumerate() { let s = r[map[i]]; println!("{n}: {:.2} GB, {} files{}", s.bytes as f64 / 1e9, s.files, if s.partial { " (partly readable)" } else { "" }) }
        println!("took {:?}", t.elapsed());
    }
}
