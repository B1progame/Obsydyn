//! The disks of this PC, each once. Linux lists every mount (in a Flatpak dozens of bind mounts of the
//! same partition), so there they are grouped by device. On Windows the list is passed through as it is.

use std::path::{Path, PathBuf};

/// The label of the disk the system is on (a language key, translated by the pages).
pub const SYSTEM: &str = "System disk";

/// One line of the mount list, as the system reports it.
#[derive(Clone, Debug)]
pub struct Mount { pub device: String, pub mount: PathBuf, pub fstype: String, pub total: u64, pub free: u64, pub removable: bool }

/// One disk.
#[derive(Clone, Debug, PartialEq)]
pub struct Disk {
    /// the device (Linux) or volume label (Windows)
    pub name: String,
    /// the one mount that stands for the disk
    pub mount: PathBuf,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
    /// other places the same disk is reachable at; empty on Windows
    pub aliases: Vec<PathBuf>,
    /// a readable name; empty on Windows
    pub label: String,
    /// only system folders of it are visible: nothing to install into
    pub system_only: bool,
}

impl Disk {
    /// Shown as a place for games. On Linux a USB drive counts too (it is where a handheld keeps them);
    /// on Windows sticks and card readers stay out.
    pub fn for_games(&self) -> bool { !self.removable || (!cfg!(windows) && !self.system_only) }
}

/// The disks right now; empty when the system does not tell.
pub fn real() -> Vec<Disk> {
    let Ok(list) = sysinfo::Disks::new_with_refreshed_list() else { return vec![] };
    let list: Vec<Mount> = list.iter().map(|d| Mount {
        device: d.name().to_string_lossy().to_string(),
        mount: d.mount_point().to_path_buf(),
        fstype: d.file_system().to_string_lossy().to_string(),
        total: d.total_space(),
        free: d.available_space(),
        removable: d.is_removable(),
    }).collect();
    let mut home = crate::sources::home();
    if !cfg!(windows) { if let Ok(h) = std::fs::canonicalize(&home) { home = h } }
    arrange(list, &home, cfg!(windows))
}

/// How much of `folder` one of these mounts covers (the longest one), or None.
pub fn reach<'a>(folder: &Path, mounts: impl IntoIterator<Item = &'a Path>) -> Option<usize> {
    mounts.into_iter().filter(|m| folder.starts_with(m)).map(|m| m.as_os_str().len()).max()
}

/// The disk a folder is on.
pub fn holding<'a>(disks: &'a [Disk], folder: &Path) -> Option<&'a Disk> {
    disks.iter()
        .filter_map(|d| reach(folder, std::iter::once(d.mount.as_path()).chain(d.aliases.iter().map(PathBuf::as_path))).map(|n| (n, d)))
        .max_by_key(|x| x.0)
        .map(|x| x.1)
}

/// File systems that are not a disk.
const VIRTUAL: &[&str] = &["tmpfs", "ramfs", "devtmpfs", "devfs", "overlay", "squashfs", "composefs", "erofs", "efivarfs", "nsfs", "iso9660", "fuse.portal", "fuse.gvfsd-fuse", "fuse.snapfuse"];
/// Start-up partitions: never shown.
const BOOT: &[&str] = &["/boot", "/efi"];
/// Mounts that only stand for a disk when nothing better of it is visible.
const SYSTEM_DIRS: &[&str] = &["/app", "/usr", "/etc", "/run/host", "/run/flatpak", "/run/user", "/newroot", "/oldroot", "/sysroot", "/ostree", "/nix", "/dev", "/tmp",
    "/var/lib", "/var/tmp", "/var/cache", "/var/config", "/var/data", "/var/log"];
/// Where other disks are usually mounted.
const MEDIA: &[&str] = &["/run/media", "/var/run/media", "/media", "/mnt", "/var/mnt"];

fn under(p: &Path, dirs: &[&str]) -> bool { dirs.iter().any(|d| p.starts_with(d)) }

/// Lower is better: home folder, removable and extra disks, "/", anything else, system folders.
fn rank(m: &Path, home: &Path) -> (u8, usize) {
    let len = m.as_os_str().len();
    if under(m, SYSTEM_DIRS) { (4, len) }
    else if !home.as_os_str().is_empty() && home.starts_with(m) { (0, usize::MAX - len) }
    else if under(m, MEDIA) { (1, len) }
    else if m == Path::new("/") { (2, len) }
    else { (3, len) }
}

/// The rules, without touching the system.
pub fn arrange(list: Vec<Mount>, home: &Path, windows: bool) -> Vec<Disk> {
    if windows {
        return list.into_iter().map(|m| Disk { name: m.device, mount: m.mount, total: m.total, free: m.free, removable: m.removable, aliases: vec![], label: String::new(), system_only: false }).collect();
    }
    // An atomic system (Bazzite): /home and /mnt are links into /var.
    let ostree = list.iter().any(|m| under(&m.mount, &["/sysroot", "/ostree", "/var/home"]));
    let (named, other): (Vec<Mount>, Vec<Mount>) = list.into_iter()
        .filter(|m| m.total > 0 && !VIRTUAL.contains(&m.fstype.as_str()) && !under(&m.mount, BOOT))
        .partition(|m| m.device.starts_with("/dev/"));
    // bind mounts and btrfs subvolumes share the device
    let mut groups: Vec<Vec<Mount>> = vec![];
    for m in named {
        match groups.iter_mut().find(|g| g[0].device == m.device) { Some(g) => g.push(m), None => groups.push(vec![m]) }
    }
    // without a usable device: the same file system with exactly the same sizes is the same disk
    for m in other {
        match groups.iter_mut().find(|g| g.iter().any(|x| x.fstype == m.fstype && x.total == m.total && x.free == m.free)) { Some(g) => g.push(m), None => groups.push(vec![m]) }
    }
    let system = |g: &[Mount]| g.iter().any(|m| m.mount == Path::new("/") || under(&m.mount, &["/usr", "/etc", "/sysroot"]));
    let any_system = groups.iter().any(|g| system(g));
    let mut out: Vec<Disk> = groups.into_iter().filter_map(|g| {
        let best = g.iter().min_by(|a, b| rank(&a.mount, home).cmp(&rank(&b.mount, home)).then_with(|| a.mount.cmp(&b.mount)))?.clone();
        let is_system = system(&g) || (!any_system && best.mount == Path::new("/var/home"));
        let label = match best.mount.file_name() {
            Some(n) if !is_system => n.to_string_lossy().to_string(),
            _ => SYSTEM.to_string(),
        };
        let mut aliases: Vec<PathBuf> = vec![];
        for m in &g { if m.mount != best.mount && !aliases.contains(&m.mount) { aliases.push(m.mount.clone()) } }
        let system_only = under(&best.mount, SYSTEM_DIRS);
        Some(Disk { name: best.device, mount: best.mount, total: best.total, free: best.free, removable: best.removable, aliases, label, system_only })
    }).collect();
    if ostree {
        for (real, link) in [("/var/home", "/home"), ("/var/mnt", "/mnt")] {
            for d in &mut out {
                let extra: Vec<PathBuf> = std::iter::once(&d.mount).chain(&d.aliases)
                    .filter_map(|m| m.strip_prefix(real).ok())
                    .map(|rest| if rest.as_os_str().is_empty() { PathBuf::from(link) } else { Path::new(link).join(rest) })
                    .collect();
                d.aliases.extend(extra);
            }
            // the link leads to whatever disk holds the real folder, mounted there or not
            let at = holding(&out, Path::new(real)).map(|d| d.mount.clone());
            let taken = out.iter().any(|d| d.mount == Path::new(link) || d.aliases.iter().any(|a| a == Path::new(link)));
            if let (false, Some(at)) = (taken, at) {
                if let Some(d) = out.iter_mut().find(|d| d.mount == at) { d.aliases.push(PathBuf::from(link)) }
            }
        }
    }
    // the disk with the home folder leads the list
    if let Some(at) = holding(&out, home).map(|d| d.mount.clone()) { out.sort_by_key(|d| d.mount != at) }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const G: u64 = 1_000_000_000;
    const HOME: &str = "/var/home/player";

    fn m(device: &str, mount: &str, fstype: &str, total: u64, free: u64) -> Mount {
        Mount { device: device.into(), mount: mount.into(), fstype: fstype.into(), total: total * G, free: free * G, removable: false }
    }

    fn flatpak() -> Vec<Mount> {
        let sys = "/dev/nvme0n1p3";
        let s = |mount: &str| m(sys, mount, "btrfs", 1000, 400);
        let mut v = vec![
            m("tmpfs", "/", "tmpfs", 16, 16),
            s("/usr"),
            s("/app"),
            s("/usr/lib/extensions/vulkan/MangoHud"),
            s("/usr/lib/extensions/vulkan/gamescope"),
            s("/usr/lib/extensions/vulkan/OBSVkCapture"),
            s("/usr/lib/x86_64-linux-gnu/GL/default"),
            s("/usr/lib/x86_64-linux-gnu/GL/nvidia-570-86-16"),
            s("/usr/lib/x86_64-linux-gnu/openh264/extra"),
            s("/usr/share/runtime/locale/de"),
            s("/usr/share/runtime/locale/en"),
            s("/app/share/runtime/locale"),
            s("/run/host/fonts"),
            s("/run/host/user-fonts"),
            s("/run/host/icons"),
            s("/run/host/os-release"),
            s("/etc/resolv.conf"),
            s("/etc/localtime"),
            s("/etc/passwd"),
            s("/var"),
            s("/var/tmp"),
            s("/var/config"),
            s("/var/data"),
            s("/var/home"),
            s("/var/lib/flatpak"),
            s("/sysroot"),
            m("/dev/nvme0n1p2", "/boot", "ext4", 2, 1),
            m("/dev/nvme0n1p1", "/boot/efi", "vfat", 1, 1),
            m("tmpfs", "/tmp", "tmpfs", 16, 15),
            m("devtmpfs", "/dev", "devtmpfs", 16, 16),
            m("portal", "/run/user/1000/doc", "fuse.portal", 3, 3),
            m("composefs", "/run/host/root", "overlay", 1, 0),
            m("/dev/nvme1n1p1", "/run/media/player/Games", "ext4", 2000, 1500),
            m("/dev/sda1", "/var/mnt/data", "btrfs", 4000, 3000),
        ];
        v.push(Mount { removable: true, ..m("/dev/sdb1", "/run/media/player/STICK", "exfat", 64, 60) });
        v
    }

    fn at<'a>(d: &'a [Disk], p: &str) -> &'a str { holding(d, Path::new(p)).and_then(|d| d.mount.to_str()).unwrap_or("") }

    #[test]
    fn flatpak_on_bazzite_shows_each_disk_once() {
        let list = flatpak();
        assert!(list.len() >= 25);
        let d = arrange(list, Path::new(HOME), false);
        let shown: Vec<(&str, &str)> = d.iter().map(|d| (d.mount.to_str().unwrap(), d.label.as_str())).collect();
        assert_eq!(shown, [("/var/home", SYSTEM), ("/run/media/player/Games", "Games"), ("/var/mnt/data", "data"), ("/run/media/player/STICK", "STICK")]);
        assert_eq!(d[0].name, "/dev/nvme0n1p3");
        assert_eq!((d[0].total, d[0].free), (1000 * G, 400 * G));
        assert!(d[3].removable && !d[1].removable);
        assert!(d.iter().all(|d| !d.system_only));
    }

    #[test]
    fn folders_map_to_the_kept_disk() {
        let d = arrange(flatpak(), Path::new(HOME), false);
        for p in ["/var/home/player/Games/x", "/home/player/Games/x", "/var/data/x", "/usr/share/x"] { assert_eq!(at(&d, p), "/var/home", "{p}") }
        assert_eq!(at(&d, "/run/media/player/Games/Portal"), "/run/media/player/Games");
        assert_eq!(at(&d, "/var/mnt/data/g"), "/var/mnt/data");
        assert_eq!(at(&d, "/mnt/data/g"), "/var/mnt/data");
    }

    #[test]
    fn home_link_works_without_a_home_mount() {
        let d = arrange(vec![m("/dev/sda3", "/sysroot", "btrfs", 500, 100), m("/dev/sda3", "/var", "btrfs", 500, 100), m("composefs", "/", "overlay", 1, 0)], Path::new(HOME), false);
        assert_eq!(d.len(), 1);
        assert_eq!((d[0].mount.to_str(), d[0].label.as_str()), (Some("/var"), SYSTEM));
        assert_eq!(at(&d, "/var/home/player/Games"), "/var");
        assert_eq!(at(&d, "/home/player/Games"), "/var");
    }

    #[test]
    fn a_disk_with_only_system_mounts_stays() {
        let d = arrange(vec![m("/dev/sda2", "/usr", "ext4", 100, 50), m("/dev/sda2", "/app", "ext4", 100, 50), m("/dev/sdb1", "/var/home", "ext4", 900, 500)], Path::new(HOME), false);
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].mount, PathBuf::from("/var/home"));
        assert_eq!(d[1].mount, PathBuf::from("/app"));
        assert!(d[1].system_only && d[1].label == SYSTEM && d[0].label == "home");
    }

    #[test]
    fn plain_linux_pc() {
        let d = arrange(vec![
            m("/dev/sda2", "/", "ext4", 200, 80),
            m("/dev/sda1", "/boot/efi", "vfat", 1, 1),
            m("/dev/sda3", "/home", "ext4", 800, 300),
            m("tmpfs", "/dev/shm", "tmpfs", 8, 8),
            m("/dev/loop3", "/snap/core/1", "squashfs", 1, 0),
            m("/dev/sdb1", "/mnt/games", "ext4", 1000, 900),
        ], Path::new("/home/player"), false);
        let shown: Vec<(&str, &str)> = d.iter().map(|d| (d.mount.to_str().unwrap(), d.label.as_str())).collect();
        assert_eq!(shown, [("/home", "home"), ("/", SYSTEM), ("/mnt/games", "games")]);
        assert!(d.iter().all(|d| d.aliases.is_empty()));
        assert_eq!(at(&d, "/home/player/Games"), "/home");
        assert_eq!(at(&d, "/opt/x"), "/");
    }

    #[test]
    fn entries_without_a_device_merge_by_size() {
        let d = arrange(vec![m("pool/a", "/data", "zfs", 100, 40), m("pool/b", "/data/b", "zfs", 100, 40), m("pool/c", "/other", "zfs", 100, 30)], Path::new("/home/player"), false);
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].mount, PathBuf::from("/data"));
    }

    #[test]
    fn windows_list_is_untouched() {
        let list = vec![m("Windows", "C:\\", "NTFS", 900, 200), m("Games", "D:\\", "NTFS", 900, 200), m("", "E:\\", "exFAT", 0, 0)];
        let d = arrange(list.clone(), Path::new("C:\\Users\\player"), true);
        assert_eq!(d.len(), 3);
        for (a, b) in list.iter().zip(&d) {
            assert_eq!((&a.device, &a.mount, a.total, a.free), (&b.name, &b.mount, b.total, b.free));
            assert!(b.aliases.is_empty() && b.label.is_empty());
        }
    }
}
