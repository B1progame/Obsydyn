//! What Obsydyn asks of a Linux desktop: the window in front (program time), taking the frame off a started game,
//! the screen's brightness and HDR. Only documented ways: KWin's scripting over D-Bus on KDE, the window manager's
//! properties on X11, gamescope's atoms in game mode, PowerDevil or brightnessctl, kscreen-doctor. Nothing permanent:
//! KWin scripts are unloaded again, a window's own state ends with the window.
//! The reading and deciding is plain code that is tested on Windows too; only the calls are Linux.
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Desk { Gamescope, Kde, X11, Other }

pub fn desk_of(gamescope_display: bool, desktop: &str, session: &str) -> Desk {
    let d = desktop.to_ascii_lowercase();
    if gamescope_display || d.contains("gamescope") { Desk::Gamescope } else if d.split(':').any(|x| x == "kde") { Desk::Kde } else if session.eq_ignore_ascii_case("x11") { Desk::X11 } else { Desk::Other }
}

/// The app id in a Flatpak program's control group ("…/app-flatpak-org.mozilla.firefox-12345.scope").
pub fn flatpak_app(cgroup: &str) -> Option<&str> {
    let rest = &cgroup[cgroup.find("app-flatpak-")? + 12..];
    let id = rest[..rest.find(".scope")?].rsplit_once('-')?.0;
    (!id.is_empty()).then_some(id)
}

/// The key of the program behind a window, the same one "All apps" lists it under: the Flatpak's id, the menu entry's
/// program, the program file, the window's class. A Steam game's window has none (its time is play time).
pub fn window_key(cgroup: &str, menu_key: Option<String>, exe: &str, class: &str) -> Option<String> {
    use obsydyn_core::appusage::app_key;
    if class.starts_with("steam_app_") { return None }
    if let Some(id) = flatpak_app(cgroup) { return Some(app_key(id)) }
    if menu_key.is_some() { return menu_key }
    let file = exe.trim_end_matches(" (deleted)");
    let k = app_key(if file.is_empty() { class } else { file });
    // a Windows program under Wine: its class names it, the file would only say "wine"
    let k = if k.starts_with("wine") { app_key(class) } else { k };
    (!k.is_empty()).then_some(k)
}

/// Folders that hold far more than one game: nothing in them is ever changed.
pub fn broad_dir(dir: &str, home: &str) -> bool {
    let d = dir.trim_end_matches('/');
    d.is_empty() || d == home.trim_end_matches('/') || d.matches('/').count() < 2 || ["/usr", "/bin", "/sbin", "/var/lib/flatpak"].iter().any(|s| d == *s || d.starts_with(&format!("{s}/")))
}

/// Whether a running program is the game in `dir`: its file or its first word lies there (Wine writes "Z:\…"), or it is
/// Wine, Java or Mono working from there. A browser the game opened inherits the folder, but none of these.
pub fn belongs(dir: &str, exe: &str, cwd: &str, arg0: &str) -> bool {
    let dir = format!("{}/", dir.trim_end_matches('/').to_lowercase());
    let plain = |p: &str| {
        let p = p.replace('\\', "/").to_lowercase();
        if p.as_bytes().get(1) == Some(&b':') { p[2..].to_string() } else { p }
    };
    let under = |p: &str| format!("{}/", plain(p).trim_end_matches('/')).starts_with(&dir);
    if under(exe) || under(arg0) { return true }
    let name = exe.rsplit('/').next().unwrap_or("").to_lowercase();
    under(cwd) && (name.starts_with("wine") || name.starts_with("java") || name.starts_with("mono"))
}

/// What a window looks like, as the KWin script reports it.
#[derive(Debug, PartialEq, Clone)]
pub struct KWindow { pub id: String, pub frame: bool, pub dialog: bool, pub minimized: bool, pub full: bool, pub w: i32, pub h: i32 }

pub fn kwindow(f: &[String]) -> Option<KWindow> {
    if f.len() != 7 { return None }
    let b = |i: usize| f[i] == "1";
    Some(KWindow { id: f[0].clone(), frame: !b(1), dialog: b(2), minimized: b(3), full: b(4), w: f[5].parse().ok()?, h: f[6].parse().ok()? })
}

/// Text that goes into a script: only what a number, an id or a bus name is made of.
fn clean(s: &str) -> String { s.chars().filter(|c| c.is_ascii_alphanumeric() || "-_.:{}".contains(*c)).collect() }

fn head(dest: &str) -> String {
    format!("var say=function(m,a){{callDBus.apply(null,['{}','/obsydyn','dev.obsydyn.KWin',m].concat(a));}};\nvar all=function(){{return workspace.windowList?workspace.windowList():workspace.clientList();}};\n", clean(dest))
}

/// Tells which window is in front, now and at every change (Plasma 5 and 6).
pub fn front_script(dest: &str) -> String {
    head(dest) + "var send=function(w){say('front',w?[String(w.pid),String(w.resourceClass),String(w.desktopFileName)]:['0','','']);};\n(workspace.windowActivated||workspace.clientActivated).connect(send);\nsend(workspace.activeWindow||workspace.activeClient);\n"
}

/// Lists the windows of these programs.
pub fn list_script(dest: &str, tag: &str, pids: &[u32]) -> String {
    let pids: Vec<String> = pids.iter().map(u32::to_string).collect();
    head(dest) + &format!("var p=[{}],l=all(),b=function(v){{return v?'1':'0';}};\nfor(var i=0;i<l.length;i++){{var w=l[i];if(p.indexOf(w.pid)<0||!w.normalWindow)continue;\nsay('window',['{t}',String(w.internalId),b(w.noBorder),b(w.dialog||w.transient),b(w.minimized),b(w.fullScreen),String(Math.round(w.width)),String(Math.round(w.height))]);}}\nsay('done',['{t}']);\n", pids.join(","), t = clean(tag))
}

/// Takes the frame off these windows and makes them cover their screen; `front` also brings them forward.
pub fn apply_script(ids: &[(String, bool)]) -> String {
    let list: Vec<String> = ids.iter().map(|(id, front)| format!("['{}',{front}]", clean(id))).collect();
    format!("var ids=[{}],l=workspace.windowList?workspace.windowList():workspace.clientList();\nfor(var i=0;i<l.length;i++)for(var j=0;j<ids.length;j++)if(String(l[i].internalId)===ids[j][0]){{l[i].noBorder=true;l[i].fullScreen=true;if(ids[j][1]){{if(workspace.windowList)workspace.activeWindow=l[i];else workspace.activeClient=l[i];}}}}\n", list.join(","))
}

/// Obsydyn's own main window: brought back and to the front (`front`), kept over every other window or not (`above`).
/// Under Wayland a program may do neither for itself. The process number does not help: a Flatpak sees another one.
pub fn own_script(front: bool, above: bool) -> String {
    format!("var l=workspace.windowList?workspace.windowList():workspace.clientList();\nfor(var i=0;i<l.length;i++){{var w=l[i],c=String(w.resourceClass)+' '+String(w.desktopFileName);\nif(!w.normalWindow||!/^Obsydyn( <\\d+>)?$/.test(String(w.caption))||!/obsydyn/i.test(c)||/lite/i.test(c))continue;\nw.keepAbove={above};if({front}){{w.minimized=false;if(workspace.windowList)workspace.activeWindow=w;else workspace.activeClient=w;}}}}\n")
}

/// Gives the keyboard and controller focus to one window; without an `id` to the topmost fullscreen window that is not
/// Obsydyn's and fills the screen (a game that lost it to one of Obsydyn's own small windows).
pub fn focus_script(id: Option<&str>) -> String {
    let pick = match id {
        Some(id) => format!("String(w.internalId)==='{}'", clean(id)),
        None => "w.normalWindow&&(w.fullScreen||covers(w))&&!w.minimized&&!/obsydyn/i.test(String(w.resourceClass)+String(w.desktopFileName))".into(),
    };
    // many games are a frameless window of the screen's size and never "fullscreen" for KWin
    format!("function covers(w){{try{{var a=workspace.clientArea(KWin.FullScreenArea,w);return w.width>=a.width-1&&w.height>=a.height-1;}}catch(e){{return false;}}}}\nvar l=workspace.stackingOrder||(workspace.windowList?workspace.windowList():workspace.clientList());\nfor(var i=l.length-1;i>=0;i--){{var w=l[i];if({pick}){{w.minimized=false;if(workspace.windowList)workspace.activeWindow=w;else workspace.activeClient=w;break;}}}}\n")
}

/// `busctl`'s answers: `i 80`, `as 2 "a" "b"`.
pub fn bus_int(s: &str) -> Option<i64> { s.split_whitespace().nth(1)?.parse().ok() }
pub fn bus_strings(s: &str) -> Vec<String> { if !s.starts_with("as ") { return vec![] } s.split('"').skip(1).step_by(2).map(str::to_string).collect() }

/// `brightnessctl -m`: `name,backlight,400,50%,800` as (now, most).
pub fn brightnessctl_line(s: &str) -> Option<(i64, i64)> {
    let f: Vec<&str> = s.lines().next()?.trim().split(',').collect();
    Some((f.get(2)?.parse().ok()?, f.get(4)?.parse().ok()?))
}

/// `kscreen-doctor -j`: every screen that is on and can do HDR, and whether it is on. ("hdr" is only there when it can.)
pub fn hdr_outputs(json: &str) -> Vec<(String, bool)> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    v["outputs"].as_array().map(|a| a.iter().filter(|o| o["enabled"].as_bool() == Some(true)).filter_map(|o| Some((o["name"].as_str()?.to_string(), o["hdr"].as_bool()?))).collect()).unwrap_or_default()
}

#[cfg(target_os = "linux")]
pub use imp::*;

#[cfg(target_os = "linux")]
mod imp {
    use super::*;
    use obsydyn_core::host;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::Mutex;
    use std::time::Duration;
    use webkit2gtk::gio::{self, prelude::*};
    use webkit2gtk::glib::{self};
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ConnectionExt, EventMask};
    use x11rb::rust_connection::RustConnection;

    pub fn desk() -> Desk {
        let e = |k: &str| std::env::var(k).unwrap_or_default();
        desk_of(std::env::var_os("GAMESCOPE_WAYLAND_DISPLAY").is_some(), &e("XDG_CURRENT_DESKTOP"), &e("XDG_SESSION_TYPE"))
    }

    fn out(program: &str, args: &[&str]) -> Option<String> {
        // the screen tool needs a screen, which Flatpak's helper on the host does not always have
        let env = if program == "kscreen-doctor" { host::screen_env() } else { Vec::new() };
        let o = host::command_in(program, args, None, &env).stderr(std::process::Stdio::null()).output().ok()?;
        o.status.success().then(|| String::from_utf8_lossy(&o.stdout).trim().to_string())
    }

    // ---- KWin ----

    static BUS: Mutex<Option<gio::DBusConnection>> = Mutex::new(None);
    static FRONT: Mutex<Option<(u32, String, String)>> = Mutex::new(None);
    static REPORT: Mutex<Vec<(String, KWindow)>> = Mutex::new(Vec::new());
    static DONE: Mutex<Vec<String>> = Mutex::new(Vec::new());
    static LOADED: Mutex<Vec<String>> = Mutex::new(Vec::new());
    static FRONT_ON: AtomicBool = AtomicBool::new(false);
    static NEXT: AtomicU32 = AtomicU32::new(0);

    fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

    /// Called on the bus's own thread for what a script of ours sends.
    fn heard(member: &str, f: Vec<String>) {
        match member {
            "front" if f.len() == 3 => *lock(&FRONT) = f[0].parse().ok().filter(|p| *p > 0).map(|p| (p, f[1].clone(), f[2].clone())),
            "window" if !f.is_empty() => if let Some(w) = kwindow(&f[1..]) { lock(&REPORT).push((f[0].clone(), w)) },
            "done" if f.len() == 1 => lock(&DONE).push(f[0].clone()),
            _ => {}
        }
    }

    fn bus() -> Option<gio::DBusConnection> {
        let mut g = lock(&BUS);
        if let Some(c) = g.as_ref() { return Some(c.clone()) }
        let c = gio::bus_get_sync(gio::BusType::Session, None::<&gio::Cancellable>).ok()?;
        c.add_filter(|c, m, incoming| {
            if !incoming || m.message_type() != gio::DBusMessageType::MethodCall || m.interface().as_deref() != Some("dev.obsydyn.KWin") { return Some(m.clone()) }
            let f = m.body().map(|b| (0..b.n_children()).filter_map(|i| b.child_value(i).str().map(str::to_string)).collect()).unwrap_or_default();
            heard(m.member().as_deref().unwrap_or(""), f);
            let _ = c.send_message(&m.new_method_reply(), gio::DBusSendMessageFlags::NONE);
            None
        });
        *g = Some(c.clone());
        Some(c)
    }

    fn call(dest: &str, path: &str, interface: &str, method: &str, args: Option<glib::Variant>) -> Option<glib::Variant> {
        bus()?.call_sync(Some(dest), path, interface, method, args.as_ref(), None, gio::DBusCallFlags::NONE, 1500, None::<&gio::Cancellable>).ok()
    }
    fn scripting(method: &str, args: Option<glib::Variant>) -> Option<glib::Variant> { call("org.kde.KWin", "/Scripting", "org.kde.kwin.Scripting", method, args) }

    /// Where the script files lie: a real folder the desktop can read, also from a Flatpak.
    fn script_dir() -> Option<PathBuf> {
        let base = std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))?;
        let d = base.join("obsydyn-kwin");
        std::fs::create_dir_all(&d).ok()?;
        Some(d)
    }

    /// Scripts a crashed Obsydyn left loaded are unloaded (names carry the process that loaded them).
    fn clear_stale(dir: &Path) {
        static ONCE: AtomicBool = AtomicBool::new(false);
        if ONCE.swap(true, Ordering::Relaxed) { return }
        for f in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            let Some(pid) = name.strip_prefix("obsydyn-").and_then(|n| n.split('-').next()).and_then(|p| p.parse::<u32>().ok()) else { continue };
            if pid != std::process::id() && !Path::new(&format!("/proc/{pid}")).exists() {
                unload(name.trim_end_matches(".js"));
                let _ = std::fs::remove_file(f.path());
            }
        }
    }

    fn load(name: &str, text: &str) -> bool {
        let Some(dir) = script_dir() else { return false };
        clear_stale(&dir);
        let file = dir.join(format!("{name}.js"));
        if std::fs::write(&file, text).is_err() { return false }
        unload(name);
        let ok = scripting("loadScript", Some((file.to_string_lossy().into_owned(), name.to_string()).to_variant())).is_some() && scripting("start", None).is_some();
        if ok { lock(&LOADED).push(name.to_string()) }
        ok
    }

    fn unload(name: &str) {
        let _ = scripting("unloadScript", Some((name.to_string(),).to_variant()));
        lock(&LOADED).retain(|n| n != name);
    }

    /// Everything loaded into the desktop goes again (Obsydyn is closing).
    pub fn quit() {
        let names = lock(&LOADED).clone();
        for n in names {
            unload(&n);
            if let Some(d) = script_dir() { let _ = std::fs::remove_file(d.join(format!("{n}.js"))); }
        }
    }

    // ---- the window in front ----

    fn atom(c: &RustConnection, name: &str) -> Option<u32> { Some(c.intern_atom(false, name.as_bytes()).ok()?.reply().ok()?.atom) }
    fn words(c: &RustConnection, w: u32, name: &str) -> Vec<u32> {
        let Some(a) = atom(c, name) else { return vec![] };
        c.get_property(false, w, a, AtomEnum::ANY, 0, 4096).ok().and_then(|r| r.reply().ok()).and_then(|r| Some(r.value32()?.collect())).unwrap_or_default()
    }
    fn class_of(c: &RustConnection, w: u32) -> String {
        let v = c.get_property(false, w, AtomEnum::WM_CLASS, AtomEnum::STRING, 0, 256).ok().and_then(|r| r.reply().ok()).map(|r| r.value).unwrap_or_default();
        v.split(|b| *b == 0).filter(|s| !s.is_empty()).next_back().map(|s| String::from_utf8_lossy(s).into_owned()).unwrap_or_default()
    }

    /// (pid, class) of the window named by a root property.
    fn x_front(property: &str) -> Option<(u32, String)> {
        let (c, n) = x11rb::connect(None).ok()?;
        let root = c.setup().roots[n].root;
        let w = *words(&c, root, property).first().filter(|w| **w != 0)?;
        Some((*words(&c, w, "_NET_WM_PID").first()?, class_of(&c, w)))
    }

    fn x_idle() -> u64 {
        use x11rb::protocol::screensaver::ConnectionExt as _;
        x11rb::connect(None).ok().and_then(|(c, n)| Some(c.screensaver_query_info(c.setup().roots[n].root).ok()?.reply().ok()?.ms_since_user_input as u64 / 1000)).unwrap_or(0)
    }

    fn locked() -> bool {
        call("org.freedesktop.ScreenSaver", "/ScreenSaver", "org.freedesktop.ScreenSaver", "GetActive", None).and_then(|v| v.child_value(0).get::<bool>()) == Some(true)
    }

    /// The key of a menu entry by its id ("org.kde.dolphin").
    fn menu_key(id: &str) -> Option<String> {
        if id.is_empty() || id.contains('/') { return None }
        let mut dirs: Vec<PathBuf> = ["/usr/share/applications", "/var/lib/flatpak/exports/share/applications", "/run/host/usr/share/applications"].iter().map(PathBuf::from).collect();
        if let Some(h) = std::env::var_os("HOME").map(PathBuf::from) { dirs.push(h.join(".local/share/applications")); dirs.push(h.join(".local/share/flatpak/exports/share/applications")) }
        dirs.iter().find_map(|d| std::fs::read_to_string(d.join(format!("{id}.desktop"))).ok()).and_then(|t| obsydyn_adapters::allapps::parse_desktop(&t)).map(|a| a.key)
    }

    /// (control group, program file) of a host process.
    fn about(pid: u32) -> (String, String) {
        if host::in_flatpak() {
            let s = out("sh", &["-c", "cat /proc/$1/cgroup | tr '\\n' ' '; echo; readlink /proc/$1/exe", "sh", &pid.to_string()]).unwrap_or_default();
            let mut l = s.lines();
            return (l.next().unwrap_or("").to_string(), l.next().unwrap_or("").to_string());
        }
        (std::fs::read_to_string(format!("/proc/{pid}/cgroup")).unwrap_or_default(), std::fs::read_link(format!("/proc/{pid}/exe")).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default())
    }

    /// Whether the program in front can be told here at all.
    pub fn can_see_front() -> bool {
        match desk() { Desk::Kde => scripting("isScriptLoaded", Some(("obsydyn",).to_variant())).is_some(), Desk::Gamescope | Desk::X11 => x11rb::connect(None).is_ok(), Desk::Other => false }
    }

    /// Key of the program in front and seconds without input (KDE on Wayland tells no one: a locked screen counts nothing).
    pub fn focus() -> Option<(String, u64)> {
        static LAST: Mutex<Option<((u32, String, String), Option<String>)>> = Mutex::new(None);
        let (seen, idle) = match desk() {
            Desk::Kde => {
                if !FRONT_ON.load(Ordering::Relaxed) {
                    let c = bus()?;
                    let name = c.unique_name()?;
                    FRONT_ON.store(load(&format!("obsydyn-{}-front", std::process::id()), &front_script(&name)), Ordering::Relaxed);
                }
                if locked() { return None }
                let f = lock(&FRONT).clone()?;
                (f, 0)
            }
            Desk::Gamescope => { let (p, c) = x_front("GAMESCOPE_FOCUSED_WINDOW")?; ((p, c, String::new()), 0) }
            Desk::X11 => { let (p, c) = x_front("_NET_ACTIVE_WINDOW")?; ((p, c, String::new()), x_idle()) }
            Desk::Other => return None,
        };
        let mut last = lock(&LAST);
        if last.as_ref().map_or(true, |l| l.0 != seen) {
            let (cgroup, exe) = about(seen.0);
            *last = Some((seen.clone(), window_key(&cgroup, menu_key(&seen.2), &exe, &seen.1)));
        }
        Some((last.as_ref()?.1.clone()?, idle))
    }

    // ---- borderless ----

    /// Desktop mode with a way to change a window; game mode needs none.
    pub fn can_borderless() -> bool {
        match desk() { Desk::Gamescope => false, Desk::Kde => can_see_front(), Desk::X11 | Desk::Other => std::env::var_os("DISPLAY").is_some() }
    }

    /// The host's processes that are the game in `dir`.
    pub fn game_pids(dir: &Path) -> Vec<(u32, String)> {
        let dir = dir.to_string_lossy();
        if broad_dir(&dir, &std::env::var("HOME").unwrap_or_default()) { return vec![] }
        let mut all: Vec<(u32, String, String, String)> = Vec::new();
        if host::in_flatpak() {
            let sh = "for d in /proc/[0-9]*; do [ -O $d ] || continue; printf '%s\\t%s\\t%s\\t%s\\n' ${d#/proc/} \"$(readlink $d/exe)\" \"$(readlink $d/cwd)\" \"$(tr '\\0' '\\n' <$d/cmdline 2>/dev/null | head -n1)\"; done";
            for l in out("sh", &["-c", sh]).unwrap_or_default().lines() {
                let f: Vec<&str> = l.split('\t').collect();
                if let [p, e, c, a] = f[..] { if let Ok(p) = p.parse() { all.push((p, e.into(), c.into(), a.into())) } }
            }
        } else {
            let link = |p: String| std::fs::read_link(p).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
            for f in std::fs::read_dir("/proc").into_iter().flatten().flatten() {
                let Ok(p) = f.file_name().to_string_lossy().parse::<u32>() else { continue };
                let arg0 = std::fs::read(format!("/proc/{p}/cmdline")).ok().and_then(|b| b.split(|c| *c == 0).next().map(|a| String::from_utf8_lossy(a).into_owned())).unwrap_or_default();
                all.push((p, link(format!("/proc/{p}/exe")), link(format!("/proc/{p}/cwd")), arg0));
            }
        }
        all.into_iter().filter(|(p, e, c, a)| *p != std::process::id() && belongs(&dir, e, c, a))
            .map(|(p, e, _, a)| (p, a.rsplit(['/', '\\']).next().filter(|n| !n.is_empty()).unwrap_or_else(|| e.rsplit('/').next().unwrap_or("")).to_string()))
            .collect()
    }

    /// The windows of these processes, by KWin (ids are KWin's) or by the X11 window manager (ids are windows).
    pub fn windows_of(pids: &[u32]) -> Vec<KWindow> {
        if pids.is_empty() { return vec![] }
        if desk() == Desk::Kde {
            let Some(name) = bus().and_then(|c| c.unique_name()) else { return vec![] };
            let tag = format!("t{}", NEXT.fetch_add(1, Ordering::Relaxed));
            let script = format!("obsydyn-{}-list", std::process::id());
            if !load(&script, &list_script(&name, &tag, pids)) { return vec![] }
            for _ in 0..40 { if lock(&DONE).contains(&tag) { break } std::thread::sleep(Duration::from_millis(25)); }
            unload(&script);
            lock(&DONE).retain(|t| *t != tag);
            let mut got = Vec::new();
            lock(&REPORT).retain(|(t, w)| { if *t == tag { got.push(w.clone()) } *t != tag });
            return got;
        }
        x_windows(pids).unwrap_or_default()
    }

    fn x_windows(pids: &[u32]) -> Option<Vec<KWindow>> {
        let (c, n) = x11rb::connect(None).ok()?;
        let root = c.setup().roots[n].root;
        let (dialog, splash) = (atom(&c, "_NET_WM_WINDOW_TYPE_DIALOG")?, atom(&c, "_NET_WM_WINDOW_TYPE_SPLASH")?);
        let (full, hidden) = (atom(&c, "_NET_WM_STATE_FULLSCREEN")?, atom(&c, "_NET_WM_STATE_HIDDEN")?);
        let mut got = Vec::new();
        for w in words(&c, root, "_NET_CLIENT_LIST") {
            if !words(&c, w, "_NET_WM_PID").first().is_some_and(|p| pids.contains(p)) { continue }
            let Some(g) = c.get_geometry(w).ok().and_then(|r| r.reply().ok()) else { continue };
            let (kind, state, motif) = (words(&c, w, "_NET_WM_WINDOW_TYPE"), words(&c, w, "_NET_WM_STATE"), words(&c, w, "_MOTIF_WM_HINTS"));
            // Motif hints with "decorations" set to none: the program draws no frame
            let bare = kind.contains(&splash) || (motif.first().is_some_and(|f| f & 2 != 0) && motif.get(2) == Some(&0));
            got.push(KWindow { id: w.to_string(), frame: !bare, dialog: kind.contains(&dialog), minimized: state.contains(&hidden), full: state.contains(&full), w: g.width as i32, h: g.height as i32 });
        }
        Some(got)
    }

    /// `own_script` through KWin. False: this is another desktop, or KWin did not take it.
    pub fn own_window(front: bool, above: bool) -> bool { once(&own_script(front, above)) }

    /// The game's window gets the focus. None: another desktop, ask in another way. Some(false): it has no window yet.
    pub fn focus_game(dir: Option<&Path>) -> Option<bool> {
        if desk() != Desk::Kde { return None }
        let pids: Vec<u32> = game_pids(dir?).into_iter().map(|(p, _)| p).collect();
        let best = windows_of(&pids).into_iter().max_by_key(|w| (!w.dialog, w.w as i64 * w.h as i64));
        Some(best.is_some_and(|w| once(&focus_script(Some(&w.id)))))
    }

    /// A small window of Obsydyn's own came up over a game: the game keeps the focus.
    pub fn focus_back() { once(&focus_script(None)); }

    /// Has KWin run a script a single time.
    fn once(text: &str) -> bool {
        if desk() != Desk::Kde { return false }
        let script = format!("obsydyn-{}-once{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let ok = load(&script, text);
        // the script has to stay a moment until KWin has run it; nobody waits for that
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(500));
            unload(&script);
            if let Some(d) = script_dir() { let _ = std::fs::remove_file(d.join(format!("{script}.js"))); }
        });
        ok
    }

    /// Needs a real KWin with Obsydyn and a fullscreen window in it: .github/workflows/kwin-try.yml.
    #[cfg(test)]
    mod live {
        use super::*;
        fn front() -> String { std::thread::sleep(Duration::from_millis(1500)); lock(&FRONT).clone().map(|f| format!("{} {}", f.1, f.2)).unwrap_or_default() }

        #[test]
        #[ignore]
        fn kwin_brings_obsydyn_over_a_fullscreen_window() {
            let name = bus().and_then(|c| c.unique_name()).expect("a session bus");
            assert!(load("obsydyn-try-front", &front_script(&name)), "KWin takes scripts");
            for above in [true, false] {
                // the game takes the screen and Obsydyn is minimized, as after a start
                let game = "var l=workspace.windowList?workspace.windowList():workspace.clientList();for(var i=0;i<l.length;i++){var w=l[i],o=/obsydyn/i.test(String(w.resourceClass)+w.desktopFileName);if(o)w.minimized=true;}for(var i=0;i<l.length;i++){var w=l[i];if(/xterm/i.test(String(w.resourceClass))){w.fullScreen=true;if(workspace.windowList)workspace.activeWindow=w;else workspace.activeClient=w;}}";
                assert!(load("obsydyn-try-game", game));
                let before = front();
                unload("obsydyn-try-game");
                assert!(before.to_lowercase().contains("xterm"), "the game is in front first: {before}");
                assert!(own_window(true, above));
                let after = front();
                println!("above {above}: before [{before}], after [{after}]");
                assert!(after.to_lowercase().contains("obsydyn"), "Obsydyn is in front: {after}");
            }
            // and the game gets it back, although Obsydyn is fullscreen in front
            let pids: Vec<u32> = out("pgrep", &["-x", "xterm"]).unwrap_or_default().split_whitespace().filter_map(|p| p.parse().ok()).collect();
            let seen = windows_of(&pids);
            for w in &seen { println!("the game's window: full {} minimized {} dialog {} {}x{}", w.full, w.minimized, w.dialog, w.w, w.h) }
            assert!(seen.iter().any(|w| w.full), "the stand-in for the game is fullscreen");
            if let Some(w) = seen.first() {
                assert!(once(&focus_script(Some(&w.id))));
                println!("by its id: [{}]", front());
                assert!(own_window(true, false));
                println!("Obsydyn again: [{}]", front());
            }
            focus_back();
            let back = front();
            println!("back to the game: [{back}]");
            assert!(back.to_lowercase().contains("xterm"), "the game has the focus again: {back}");
            unload("obsydyn-try-front");
        }
    }

    /// `front` per window: the first time it is also brought forward.
    pub fn make_full(ids: &[(String, bool)]) {
        if ids.is_empty() { return }
        if desk() == Desk::Kde {
            let script = format!("obsydyn-{}-apply", std::process::id());
            if load(&script, &apply_script(ids)) { std::thread::sleep(Duration::from_millis(300)); unload(&script); }
            return;
        }
        let Ok((c, n)) = x11rb::connect(None) else { return };
        let root = c.setup().roots[n].root;
        let (Some(state), Some(full), Some(active)) = (atom(&c, "_NET_WM_STATE"), atom(&c, "_NET_WM_STATE_FULLSCREEN"), atom(&c, "_NET_ACTIVE_WINDOW")) else { return };
        let mask = EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY;
        for (id, front) in ids {
            let Ok(w) = id.parse::<u32>() else { continue };
            // _NET_WM_STATE add (1), from a normal program (1): the EWMH way, the window manager decides
            let _ = c.send_event(false, root, mask, ClientMessageEvent::new(32, w, state, [1, full, 0, 1, 0]));
            if *front { let _ = c.send_event(false, root, mask, ClientMessageEvent::new(32, w, active, [1, 0, 0, 0, 0])); }
        }
        let _ = c.flush();
    }

    // ---- the screen ----

    const POWER: &str = "org.kde.ScreenBrightness";
    const OLD: [&str; 3] = ["org.kde.Solid.PowerManagement", "/org/kde/Solid/PowerManagement/Actions/BrightnessControl", "org.kde.Solid.PowerManagement.Actions.BrightnessControl"];

    fn kde_display() -> Option<String> {
        let names = bus_strings(&out("busctl", &["--user", "get-property", POWER, "/org/kde/ScreenBrightness", POWER, "DisplaysDBusNames"])?);
        Some(format!("/org/kde/ScreenBrightness/{}", names.first()?))
    }
    fn kde_int(path: &str, property: &str) -> Option<i64> { bus_int(&out("busctl", &["--user", "get-property", POWER, path, "org.kde.ScreenBrightness.Display", property])?) }
    fn old_int(method: &str) -> Option<i64> { bus_int(&out("busctl", &["--user", "call", OLD[0], OLD[1], OLD[2], method])?) }

    /// (now, most, which way) of the first screen that takes orders.
    fn light() -> Option<(i64, i64, u8)> {
        if let Some(d) = kde_display() { if let (Some(n), Some(m)) = (kde_int(&d, "Brightness"), kde_int(&d, "MaxBrightness")) { return Some((n, m, 0)) } }
        if let (Some(n), Some(m)) = (old_int("brightness"), old_int("brightnessMax")) { return Some((n, m, 1)) }
        brightnessctl_line(&out("brightnessctl", &["-m", "-c", "backlight"])?).map(|(n, m)| (n, m, 2))
    }
    pub fn brightness() -> Option<f32> { light().filter(|l| l.1 > 0).map(|(n, m, _)| n as f32 / m as f32) }
    pub fn set_brightness(v: f32) {
        let Some((_, most, way)) = light() else { return };
        let v = ((v.clamp(0.0, 1.0) * most as f32).round() as i64).to_string();
        // flag 1: no on-screen indicator for each small step
        match way {
            0 => if let Some(d) = kde_display() { out("busctl", &["--user", "call", POWER, &d, "org.kde.ScreenBrightness.Display", "SetBrightness", "iu", &v, "1"]); },
            1 => { out("busctl", &["--user", "call", OLD[0], OLD[1], OLD[2], "setBrightnessSilent", "i", &v]); }
            _ => { out("brightnessctl", &["-q", "-c", "backlight", "set", &v]); }
        }
    }

    pub fn hdr_each() -> Vec<(String, bool)> {
        if desk() != Desk::Kde { return vec![] }
        out("kscreen-doctor", &["-j"]).map(|j| hdr_outputs(&j)).unwrap_or_default()
    }
    pub fn hdr_set(screen: &str, on: bool) -> bool { out("kscreen-doctor", &[&format!("output.{screen}.hdr.{}", if on { "enable" } else { "disable" })]).is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_desktop_is_told_apart() {
        assert_eq!(desk_of(true, "KDE", "wayland"), Desk::Gamescope);
        assert_eq!(desk_of(false, "KDE", "wayland"), Desk::Kde);
        assert_eq!(desk_of(false, "XFCE", "x11"), Desk::X11);
        assert_eq!(desk_of(false, "GNOME", "wayland"), Desk::Other);
    }

    #[test]
    fn a_window_gets_the_key_all_apps_uses() {
        let cg = "0::/user.slice/app.slice/app-flatpak-org.mozilla.firefox-4242.scope";
        assert_eq!(window_key(cg, None, "/app/lib/firefox/firefox", "firefox").as_deref(), Some("org.mozilla.firefox"));
        assert_eq!(window_key("", Some("dolphin".into()), "/usr/bin/x", "y").as_deref(), Some("dolphin"));
        assert_eq!(window_key("", None, "/usr/bin/Kate (deleted)", "kate").as_deref(), Some("kate"));
        assert_eq!(window_key("", None, "/usr/bin/wine64-preloader", "notepad.exe").as_deref(), Some("notepad.exe"));
        assert_eq!(window_key("", None, "/usr/bin/wine", "steam_app_570"), None);
    }

    #[test]
    fn only_the_games_own_programs_count() {
        let d = "/home/a/Games/Hades";
        assert!(belongs(d, "/home/a/Games/Hades/hades", "", ""));
        assert!(belongs(d, "/opt/proton/wine64-preloader", "/tmp", "Z:\\home\\a\\Games\\Hades\\x64\\Hades.exe"));
        assert!(belongs(d, "/opt/proton/wine64-preloader", d, "Hades.exe"));
        assert!(!belongs(d, "/usr/lib64/firefox/firefox", d, "firefox"), "a browser the game opened");
        assert!(!belongs(d, "/home/a/Games/Hades2/x", "", ""));
        assert!(broad_dir("/usr/bin", "/home/a") && broad_dir("/home/a", "/home/a") && broad_dir("/opt", "/home/a") && !broad_dir(d, "/home/a"));
    }

    #[test]
    fn scripts_take_nothing_but_numbers_and_ids() {
        let s = list_script(":1.42';evil()//", "t1", &[5, 9]);
        assert!(s.contains("':1.42evil'") || !s.contains(";evil()"));
        assert!(s.contains("var p=[5,9]"));
        assert!(apply_script(&[("{ab-1}".into(), true)]).contains("['{ab-1}',true]"));
        assert!(focus_script(Some("{a}';evil()//")).contains("==='{a}evil'"));
        assert!(focus_script(None).contains("w.fullScreen"));
        let s = own_script(true, false);
        assert!(s.contains("w.keepAbove=false;if(true)") && s.contains(r"/^Obsydyn( <\d+>)?$/"), "{s}");
        assert!(front_script(":1.2").contains("windowActivated"));
        let f: Vec<String> = ["{a}", "0", "0", "0", "1", "1280", "720"].map(String::from).to_vec();
        assert_eq!(kwindow(&f), Some(KWindow { id: "{a}".into(), frame: true, dialog: false, minimized: false, full: true, w: 1280, h: 720 }));
        assert!(kwindow(&f[..3]).is_none());
    }

    #[test]
    fn the_desktops_answers_are_read() {
        assert_eq!(bus_int("i 80"), Some(80));
        assert_eq!(bus_strings("as 2 \"display0\" \"display1\""), ["display0", "display1"]);
        assert!(bus_strings("i 1").is_empty());
        assert_eq!(brightnessctl_line("intel_backlight,backlight,400,50%,800\n"), Some((400, 800)));
        let j = r#"{"outputs":[{"name":"HDMI-A-1","enabled":true,"hdr":false},{"name":"DP-1","enabled":true},{"name":"DP-2","enabled":false,"hdr":true}]}"#;
        assert_eq!(hdr_outputs(j), [("HDMI-A-1".to_string(), false)]);
    }
}
