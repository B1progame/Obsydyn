//! The call engine (Linux, where the webview has no WebRTC): our own small Chromium shell that runs only for a
//! call, a party or a file transfer. It talks to this process over its stdin and stdout only, one JSON object per
//! line. No port, no remote page. Keys, sealing and the family rules stay here: the engine can ask for exactly the
//! commands the webview uses on Windows. When the pipe closes (also when Obsydyn dies) it quits.
//!
//! engine -> app: {"t":"req","id":1,"cmd":"call_me","args":{}} and {"t":"ev","name":"state","data":{}}
//! app -> engine: {"t":"res","id":1,"ok":...} or {"t":"res","id":1,"err":"locked"} and {"t":"do","name":"...","data":{}}

use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{sync_channel, SyncSender, TrySendError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};

use crate::{callx, chatx, onlinex};

/// A stored file piece is at most 1 MiB + 4 KiB, a third more in base64; nothing else comes near.
pub(crate) const MAX_LINE: usize = 3 << 20;
/// How long a closed pipe may take to end the engine before it is killed.
const GRACE: Duration = Duration::from_millis(1500);
/// Requests answered at the same time; more wait in the pipe.
const WORKERS: usize = 8;

/// Everything the engine may ask for.
pub(crate) const COMMANDS: [&str; 9] = ["call_api", "call_me", "chat_peers", "chat_signal", "chat_stun",
    "chat_store_get", "chat_store_put", "chat_store_del", "chat_store_keys"];

/// The next line, None at the end. A line over the limit is an error: the pipe is then given up.
pub(crate) fn read_line(r: &mut impl BufRead) -> std::io::Result<Option<Vec<u8>>> {
    let mut line = Vec::new();
    if r.take(MAX_LINE as u64 + 1).read_until(b'\n', &mut line)? == 0 { return Ok(None) }
    if line.last() == Some(&b'\n') { line.pop(); }
    if line.len() > MAX_LINE { return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "line too long")) }
    Ok(Some(line))
}

/// A stored piece as it crosses the pipe.
pub(crate) fn pack(bytes: &[u8]) -> Value { json!({ "bytes": STANDARD.encode(bytes) }) }

pub(crate) fn unpack(args: &Value) -> Result<Vec<u8>, String> {
    args.get("bytes").and_then(Value::as_str).and_then(|s| STANDARD.decode(s).ok()).ok_or_else(|| "message".into())
}

pub(crate) type Host = Arc<dyn Fn(&str, &Value) -> Result<Value, String> + Send + Sync>;
pub(crate) type Events = Arc<dyn Fn(Value) + Send + Sync>;

/// A write that hangs this long means the engine no longer listens: it is killed.
const DEADLINE: Duration = Duration::from_secs(5);
/// Lines waiting for the writer thread.
const QUEUE: usize = 64;

/// Nothing writes to the engine while holding a lock: lines go through a bounded queue to a thread of their own.
struct Pipe {
    queue: Mutex<Option<SyncSender<Vec<u8>>>>,
    /// since when the writer thread has been inside one write
    stuck: Mutex<Option<Instant>>,
    child: Mutex<Child>,
}

fn held<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

impl Pipe {
    fn exited(&self) -> bool { !matches!(held(&self.child).try_wait(), Ok(None)) }

    fn kill(&self) {
        let mut c = held(&self.child);
        let _ = c.kill();
        let _ = c.wait();
    }

    fn write(&self, v: &Value) -> Result<(), String> {
        let mut line = serde_json::to_vec(v).map_err(|_| "message")?;
        if line.len() > MAX_LINE { return Err("message".into()) }
        line.push(b'\n');
        let from = Instant::now();
        loop {
            let Some(queue) = held(&self.queue).clone() else { return Err("gone".into()) };
            line = match queue.try_send(line) {
                Ok(()) => return Ok(()),
                Err(TrySendError::Full(back)) => back,
                Err(TrySendError::Disconnected(_)) => return Err("gone".into()),
            };
            if from.elapsed() > DEADLINE { self.kill(); return Err("gone".into()) }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// Closes the pipe (the writer drains what is queued, then lets go of it) and kills an engine that stays.
    fn close(&self) {
        held(&self.queue).take();
        let from = Instant::now();
        while !self.exited() {
            if from.elapsed() > GRACE { self.kill(); break }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

pub(crate) struct Engine {
    pipe: Arc<Pipe>,
}

impl Engine {
    /// `events` gets every event of the engine, and once `{"name":"gone"}` when it is over, with `started` false
    /// if its page never came up.
    pub(crate) fn start(mut cmd: Command, host: Host, events: Events) -> Result<Engine, String> {
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped());
        if !cfg!(debug_assertions) { cmd.stderr(Stdio::null()); }
        let mut child = cmd.spawn().map_err(|_| "engine")?;
        let (Some(mut input), Some(output)) = (child.stdin.take(), child.stdout.take()) else { return Err("engine".into()) };
        let (queue, lines) = sync_channel::<Vec<u8>>(QUEUE);
        let pipe = Arc::new(Pipe { queue: Mutex::new(Some(queue)), stuck: Mutex::new(None), child: Mutex::new(child) });
        let writing = pipe.clone();
        std::thread::spawn(move || {
            for line in lines {
                *held(&writing.stuck) = Some(Instant::now());
                let done = input.write_all(&line).and_then(|_| input.flush());
                *held(&writing.stuck) = None;
                if done.is_err() { break }
            }
        });
        let watched = pipe.clone();
        std::thread::spawn(move || {
            while !watched.exited() {
                if held(&watched.stuck).is_some_and(|since| since.elapsed() > DEADLINE) { watched.kill(); }
                std::thread::sleep(Duration::from_millis(200));
            }
        });
        let reading = pipe.clone();
        std::thread::spawn(move || {
            let pipe = reading;
            let mut started = false;
            let mut output = BufReader::new(output);
            // one token per request that is being answered; a full channel holds the pipe back
            let (free, busy) = sync_channel::<()>(WORKERS);
            let busy = Arc::new(Mutex::new(busy));
            while let Ok(Some(line)) = read_line(&mut output) {
                let Ok(mut v) = serde_json::from_slice::<Value>(&line) else { continue };
                match v.get("t").and_then(Value::as_str) {
                    Some("req") => {
                        let id = v["id"].clone();
                        let cmd = v["cmd"].as_str().unwrap_or_default().to_string();
                        let args = v["args"].take();
                        if !COMMANDS.contains(&cmd.as_str()) {
                            let _ = pipe.write(&json!({ "t": "res", "id": id, "err": "unknown" }));
                            continue;
                        }
                        let _ = free.send(());
                        let (pipe, host, busy) = (pipe.clone(), host.clone(), busy.clone());
                        std::thread::spawn(move || {
                            let res = match host(&cmd, &args) {
                                Ok(ok) => json!({ "t": "res", "id": id, "ok": ok }),
                                Err(e) => json!({ "t": "res", "id": id, "err": e }),
                            };
                            let _ = pipe.write(&res);
                            let _ = held(&busy).try_recv();
                        });
                    }
                    Some("ev") => {
                        if v["name"] == "ready" { started = true; }
                        events(v)
                    }
                    _ => {}
                }
            }
            // a broken or closed pipe: nothing may stay running behind it
            pipe.close();
            events(json!({ "t": "ev", "name": "gone", "data": { "started": started } }));
        });
        Ok(Engine { pipe })
    }

    pub(crate) fn send(&self, name: &str, data: Value) -> Result<(), String> {
        self.pipe.write(&json!({ "t": "do", "name": name, "data": data }))
    }

    /// Closes the pipe and, if the engine does not leave by itself in time, kills it.
    pub(crate) fn stop(&self) { self.pipe.close() }

    #[cfg(test)]
    pub(crate) fn running(&self) -> bool { !self.pipe.exited() }
}

impl Drop for Engine {
    fn drop(&mut self) { self.stop() }
}

/// Where the reason is known, the person reads it: an AppImage cannot bring the sandbox's helper with it, so on a
/// system that forbids user namespaces (Ubuntu 23.10 and newer) the engine cannot start. It is never started
/// without the sandbox.
fn why_gone(started: bool, appimage: bool, restricted: bool) -> &'static str {
    if !started && appimage && restricted { "sandbox" } else { "" }
}

fn userns_restricted() -> bool {
    let is = |file: &str, v: &str| std::fs::read_to_string(file).is_ok_and(|s| s.trim() == v);
    is("/proc/sys/kernel/apparmor_restrict_unprivileged_userns", "1") || is("/proc/sys/kernel/unprivileged_userns_clone", "0")
}

fn appimage() -> bool { std::env::var_os("APPIMAGE").is_some() && !obsydyn_core::host::in_flatpak() }

// ---- the running engine of this app ----

/// The one engine, with its number and the profile it was started for. Never held while writing to it.
static RUNNING: Mutex<Option<(u64, i64, Arc<Engine>)>> = Mutex::new(None);
static COUNT: AtomicU64 = AtomicU64::new(0);
/// The number of the engine whose words still count; 0 when none does.
static CURRENT: AtomicU64 = AtomicU64::new(0);

/// Only Linux has one: Windows calls inside its webview, as before.
fn program(app: &AppHandle) -> Option<Command> {
    if !cfg!(target_os = "linux") { return None }
    let exe = app.path().resource_dir().ok()?.join("engine").join("obsydyn-engine");
    if !exe.is_file() { return None }
    // inside the Flatpak Chromium's sandbox needs zypak
    Some(if obsydyn_core::host::in_flatpak() {
        let mut c = Command::new("zypak-wrapper");
        c.arg(exe);
        c
    } else { Command::new(exe) })
}

/// Reading and writing a stored piece, as base64 on the pipe.
pub(crate) fn stored(dir: &std::path::Path, cmd: &str, a: &Value) -> Result<Value, String> {
    let key = text(a, "key");
    if cmd == "chat_store_put" {
        chatx::put(dir, &key, &unpack(a)?, chatx::LIMIT)?;
        return Ok(Value::Null)
    }
    let name = chatx::file_of(&key).ok_or("message")?;
    Ok(pack(&std::fs::read(dir.join(name)).unwrap_or_default()))
}

fn text(a: &Value, k: &str) -> String { a.get(k).and_then(Value::as_str).unwrap_or_default().to_string() }

/// The same commands, with the same checks, as the webview calls on Windows.
fn answer(app: &AppHandle, profile: i64, cmd: &str, a: &Value) -> Result<Value, String> {
    // another profile at the PC: this engine gets nothing any more
    if onlinex::chat_profile(app) != Ok(profile) { return Err("chatoff".into()) }
    let app = app.clone();
    Ok(match cmd {
        "call_api" => callx::call_api(app, text(a, "method"), text(a, "path"), a.get("body").filter(|v| !v.is_null()).cloned())?,
        "call_me" => callx::call_me(app)?,
        "chat_peers" => json!(chatx::chat_peers(app, text(a, "conv"))?),
        "chat_signal" => json!(chatx::chat_signal(app, text(a, "conv"), text(a, "device"), a["signal"].clone())?),
        "chat_stun" => json!(chatx::chat_stun(app)?),
        "chat_store_get" | "chat_store_put" => stored(&chatx::mine(&app)?, cmd, a)?,
        "chat_store_del" => json!(chatx::chat_store_del(app, text(a, "key"))?),
        "chat_store_keys" => json!(chatx::chat_store_keys(app, text(a, "prefix"))?),
        _ => return Err("unknown".into()),
    })
}

#[tauri::command]
pub fn engine_available(app: AppHandle) -> bool { program(&app).is_some() }

/// Hands the page's wish to the engine, starting it if need be.
#[tauri::command(async)]
pub fn engine_send(app: AppHandle, name: String, data: Value) -> Result<(), String> {
    let (profile, client) = onlinex::chat_client(&app)?;
    let mut slot = held(&RUNNING);
    let old = if slot.as_ref().is_some_and(|(_, p, _)| *p != profile) { slot.take() } else { None };
    if slot.is_none() {
        if chatx::parents_lock(&client, profile) { return Err("locked".into()) }
        let cmd = program(&app).ok_or("engine")?;
        let nr = COUNT.fetch_add(1, Ordering::SeqCst) + 1;
        CURRENT.store(nr, Ordering::SeqCst);
        let (host_app, events_app) = (app.clone(), app.clone());
        let engine = Engine::start(cmd, Arc::new(move |c, a| answer(&host_app, profile, c, a)), Arc::new(move |mut v| {
            // a stopped engine says nothing any more, and its late "gone" must not take away its successor
            if CURRENT.load(Ordering::SeqCst) != nr { return }
            if v["name"] == "gone" {
                CURRENT.store(0, Ordering::SeqCst);
                let gone = { let mut slot = held(&RUNNING); if slot.as_ref().is_some_and(|(n, _, _)| *n == nr) { slot.take() } else { None } };
                drop(gone);
                crate::callx::call_state(false);
                v["data"]["why"] = why_gone(v["data"]["started"] == true, appimage(), userns_restricted()).into();
            }
            let _ = events_app.emit("engine", v);
        }))?;
        *slot = Some((nr, profile, Arc::new(engine)));
    }
    let engine = slot.as_ref().map(|s| s.2.clone()).ok_or("engine")?;
    drop(slot);
    drop(old);
    engine.send(&name, data).map_err(|e| match why_gone(false, appimage(), userns_restricted()) { "" => e, why => why.into() })
}

/// Ends the engine: microphone and camera are off with it.
#[tauri::command(async)]
pub fn engine_stop() {
    CURRENT.store(0, Ordering::SeqCst);
    let slot = held(&RUNNING).take();
    if let Some((_, _, engine)) = slot { engine.stop() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn lines_have_a_limit() {
        let mut r = std::io::Cursor::new(b"a\nbb".to_vec());
        assert_eq!(read_line(&mut r).unwrap(), Some(b"a".to_vec()));
        assert_eq!(read_line(&mut r).unwrap(), Some(b"bb".to_vec()));
        assert_eq!(read_line(&mut r).unwrap(), None);
        let mut long = std::io::Cursor::new(vec![b'x'; MAX_LINE + 10]);
        assert!(read_line(&mut long).is_err());
        let mut full = vec![b'x'; MAX_LINE];
        full.push(b'\n');
        assert_eq!(read_line(&mut std::io::Cursor::new(full)).unwrap().map(|l| l.len()), Some(MAX_LINE));
        // the largest stored piece still fits
        assert!(serde_json::to_vec(&pack(&vec![7u8; (1 << 20) + 4096])).unwrap().len() < MAX_LINE - 1024);
        assert_eq!(unpack(&pack(b"abc")).unwrap(), b"abc");
        assert!(unpack(&json!({})).is_err());
    }

    /// A stand-in engine: node, which is on every machine that builds the page.
    fn stand_in(script: &str, host: Host) -> (Engine, mpsc::Receiver<Value>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        let mut cmd = Command::new("node");
        cmd.args(["-e", script]);
        let engine = Engine::start(cmd, host, Arc::new(move |v| { let _ = tx.lock().unwrap().send(v); })).unwrap();
        (engine, rx)
    }

    #[test]
    fn asks_answers_and_only_listed_commands() {
        let script = r#"
            const say = o => process.stdout.write(JSON.stringify(o) + '\n')
            const rl = require('readline').createInterface({ input: process.stdin })
            rl.on('line', l => say({ t: 'ev', name: 'got', data: JSON.parse(l) }))
            rl.on('close', () => process.exit(0))
            say({ t: 'req', id: 1, cmd: 'call_me', args: {} })
            say({ t: 'req', id: 2, cmd: 'online_unlink', args: {} })
            process.stdout.write('not json\n')
        "#;
        let (engine, rx) = stand_in(script, Arc::new(|cmd, _| if cmd == "call_me" { Err("locked".into()) } else { panic!("{cmd}") }));
        let mut got = [rx.recv_timeout(Duration::from_secs(20)).unwrap(), rx.recv_timeout(Duration::from_secs(20)).unwrap()]
            .map(|v| v["data"].clone());
        got.sort_by_key(|v| v["id"].as_i64());
        assert_eq!(got[0], json!({ "t": "res", "id": 1, "err": "locked" }));
        assert_eq!(got[1], json!({ "t": "res", "id": 2, "err": "unknown" }));
        engine.send("hi", json!(1)).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(20)).unwrap()["data"], json!({ "t": "do", "name": "hi", "data": 1 }));
        engine.stop();
        assert!(!engine.running());
        assert_eq!(rx.recv_timeout(Duration::from_secs(20)).unwrap()["name"], "gone");
        assert!(engine.send("hi", json!(1)).is_err());
    }

    #[test]
    fn an_engine_that_will_not_leave_is_killed() {
        let (engine, rx) = stand_in("setInterval(() => {}, 1000)", Arc::new(|_, _| Ok(Value::Null)));
        let from = Instant::now();
        engine.stop();
        assert!(!engine.running() && from.elapsed() < Duration::from_secs(4));
        assert_eq!(rx.recv_timeout(Duration::from_secs(20)).unwrap()["name"], "gone");
    }

    #[test]
    fn a_hung_engine_blocks_nobody_and_is_killed() {
        let (engine, _rx) = stand_in("setInterval(() => {}, 1000)", Arc::new(|_, _| Ok(Value::Null)));
        let engine = Arc::new(engine);
        let (done, waited) = mpsc::channel();
        let writer = engine.clone();
        std::thread::spawn(move || {
            let big = "x".repeat(1 << 20);
            for _ in 0..200 {
                if writer.send("hi", json!(big)).is_err() { break }
            }
            writer.stop();
            let _ = done.send(());
        });
        waited.recv_timeout(Duration::from_secs(30)).expect("writing to a hung engine never came back");
        assert!(!engine.running());
    }

    #[test]
    fn only_a_blocked_sandbox_is_called_one() {
        assert_eq!(why_gone(false, true, true), "sandbox");
        for (started, appimage, restricted) in [(true, true, true), (false, false, true), (false, true, false)] {
            assert_eq!(why_gone(started, appimage, restricted), "");
        }
    }

    #[test]
    fn too_long_a_line_ends_it() {
        let script = format!("process.stdout.write('x'.repeat({})); setInterval(() => {{}}, 1000)", MAX_LINE + 2);
        let (engine, rx) = stand_in(&script, Arc::new(|_, _| Ok(Value::Null)));
        assert_eq!(rx.recv_timeout(Duration::from_secs(20)).unwrap()["name"], "gone");
        assert!(!engine.running());
    }
}
