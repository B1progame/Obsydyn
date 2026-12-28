//! "Use this account in Obsydyn": a named pipe for the same Windows user only. Obsydyn asks who is signed in
//! here and, after the person chose there, asks to have its own link code confirmed. Lite asks the person
//! itself, naming the program, and then presses "connect" in its own page. Nothing secret leaves Lite.
//! The same rules on Linux: lite/electron/handoff.mjs.

use serde_json::{json, Value};
use std::time::{Duration, Instant};

/// A ticket from "who" is good for one question, this long.
const TICKET: Duration = Duration::from_secs(60);
/// An answer given after this long does not count: the person was not there.
const DIALOG: Duration = Duration::from_secs(60);
/// Questions shown to the person in any ten minutes, and "who" in any minute.
const ASKS: usize = 3;
const WHOS: usize = 30;

#[derive(Clone, Default)]
pub struct Account { pub id: String, pub username: String, pub name: String, pub picture: Option<String> }

/// What the rules need from the program around them.
pub trait Host {
    /// The saved server, "" when there is none.
    fn origin(&self) -> String;
    fn account(&self) -> Option<Account>;
    /// Ask the person. `program` is what is asking.
    fn confirm(&self, program: &str, code: &str, account: &Account) -> bool;
    /// Confirm the link code with the signed-in account.
    fn approve(&self, code: &str) -> bool;
    fn now(&self) -> Instant { Instant::now() }
    /// 16 random bytes as hex.
    fn ticket(&self) -> Option<String>;
}

#[derive(Default)]
pub struct Gate {
    tickets: Vec<(String, Instant)>,
    asks: Vec<Instant>,
    whos: Vec<Instant>,
    asking: bool,
}

fn no(why: &str) -> Value { json!({ "ok": false, "error": why }) }

fn valid_code(c: &str) -> bool {
    c.len() == 9 && c.bytes().enumerate().all(|(i, b)| if i == 4 { b == b'-' } else { b.is_ascii_uppercase() || b.is_ascii_digit() })
}

/// One request, one answer. The lock on the gate is never held while the person decides.
pub fn answer(gate: &std::sync::Mutex<Gate>, host: &dyn Host, program: &str, line: &str) -> Value {
    let lock = || gate.lock().unwrap_or_else(|e| e.into_inner());
    let Ok(v) = serde_json::from_str::<Value>(line) else { return no("failed") };
    if v["v"] != 1 { return no("failed") }
    let text = |k: &str| v[k].as_str().unwrap_or_default();
    match text("op") {
        "who" => {
            let now = host.now();
            {
                let mut g = lock();
                g.whos.retain(|t| now - *t < Duration::from_secs(60));
                if g.whos.len() >= WHOS { return no("rate") }
                g.whos.push(now);
            }
            let origin = host.origin();
            let Some(a) = (!origin.is_empty()).then(|| host.account()).flatten() else { return no("nobody") };
            let Some(ticket) = host.ticket() else { return no("failed") };
            let mut g = lock();
            let now = host.now();
            g.tickets.retain(|(_, t)| now - *t < TICKET);
            if g.tickets.len() >= 8 { g.tickets.remove(0); }
            g.tickets.push((ticket.clone(), now));
            json!({ "ok": true, "server": origin, "ticket": ticket, "account": { "id": a.id, "username": a.username, "name": a.name, "picture": a.picture } })
        }
        "approve" => {
            let now = host.now();
            {
                // single use: gone with the first try, whatever comes of it
                let mut g = lock();
                let Some(i) = g.tickets.iter().position(|(t, _)| t == text("ticket")) else { return no("ticket") };
                let (_, made) = g.tickets.remove(i);
                if now - made >= TICKET { return no("expired") }
            }
            let code = text("code").to_string();
            if !valid_code(&code) { return no("failed") }
            if text("server") != host.origin() { return no("server") }
            let Some(account) = host.account() else { return no("nobody") };
            if text("user") != account.id { return no("changed") }
            {
                let mut g = lock();
                if g.asking { return no("busy") }
                g.asks.retain(|t| now - *t < Duration::from_secs(600));
                if g.asks.len() >= ASKS { return no("rate") }
                g.asks.push(now);
                g.asking = true;
            }
            let yes = host.confirm(program, &code, &account);
            lock().asking = false;
            if !yes { return no("refused") }
            if host.now() - now >= DIALOG { return no("expired") }
            // the account or the server may have changed while the question stood there
            if text("server") != host.origin() || host.account().map(|a| a.id) != Some(account.id) { return no("changed") }
            if host.approve(&code) { json!({ "ok": true }) } else { no("failed") }
        }
        _ => no("failed"),
    }
}

/// Listens until the program ends. One pipe per Windows user, readable and writable by that user alone.
pub fn serve(name: String, host: std::sync::Arc<dyn Host + Send + Sync>) {
    use std::io::{Read, Write};
    use std::os::windows::io::{AsRawHandle, FromRawHandle};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_PIPE_CONNECTED, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Security::Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
    use windows_sys::Win32::Security::SECURITY_ATTRIBUTES;
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX};
    use windows_sys::Win32::System::Pipes::{ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, PeekNamedPipe, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT};

    let Some(sid) = crate::winuser::my_sid() else { return };
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    std::thread::spawn(move || {
        let mut descriptor = std::ptr::null_mut();
        // this user, nobody else (not even "Everyone may read", which is a pipe's default)
        let sddl = wide(&format!("D:P(A;;GA;;;{sid})"));
        if unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), SDDL_REVISION_1, &mut descriptor, std::ptr::null_mut()) } == 0 { return }
        let attributes = SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: descriptor, bInheritHandle: 0 };
        let name = wide(&name);
        let make = |first: bool| {
            let open = PIPE_ACCESS_DUPLEX | if first { FILE_FLAG_FIRST_PIPE_INSTANCE } else { 0 };
            let h = unsafe { CreateNamedPipeW(name.as_ptr(), open, PIPE_TYPE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, PIPE_UNLIMITED_INSTANCES, 4096, 4096, 0, &attributes) };
            (h != INVALID_HANDLE_VALUE).then(|| unsafe { std::fs::File::from_raw_handle(h.cast()) })
        };
        let gate = std::sync::Arc::new(std::sync::Mutex::new(Gate::default()));
        let open = std::sync::Arc::new(AtomicUsize::new(0));
        // somebody else holds the name: stay silent rather than share it
        let Some(mut next) = make(true) else { return };
        loop {
            let handle = next.as_raw_handle().cast();
            let connected = unsafe { ConnectNamedPipe(handle, std::ptr::null_mut()) != 0 || GetLastError() == ERROR_PIPE_CONNECTED };
            // the next one first, so the name is never free
            let Some(fresh) = make(false) else { return };
            let mut pipe = std::mem::replace(&mut next, fresh);
            if !connected || open.load(Ordering::SeqCst) >= 4 { continue }
            open.fetch_add(1, Ordering::SeqCst);
            let (gate, host, open) = (gate.clone(), host.clone(), open.clone());
            std::thread::spawn(move || {
                let handle = pipe.as_raw_handle().cast();
                let mut pid = 0u32;
                let same = unsafe { GetNamedPipeClientProcessId(handle, &mut pid) } != 0 && crate::winuser::same_user(pid);
                let started = Instant::now();
                let mut line = Vec::new();
                // never a read that could wait for ever
                while same && !line.contains(&b'\n') && line.len() < 2048 && started.elapsed() < Duration::from_secs(5) {
                    let mut there = 0u32;
                    if unsafe { PeekNamedPipe(handle, std::ptr::null_mut(), 0, std::ptr::null_mut(), &mut there, std::ptr::null_mut()) } == 0 { break }
                    if there == 0 { std::thread::sleep(Duration::from_millis(30)); continue }
                    let mut part = vec![0; (there as usize).min(2048)];
                    let Ok(n) = pipe.read(&mut part) else { break };
                    line.extend_from_slice(&part[..n]);
                }
                if let Some(end) = line.iter().position(|b| *b == b'\n') {
                    let text = String::from_utf8_lossy(&line[..end]).into_owned();
                    let reply = answer(&gate, &*host, &program_of(pid), &text).to_string() + "\n";
                    let _ = pipe.write_all(reply.as_bytes());
                    // waits until the other side has read it
                    let _ = pipe.sync_all();
                }
                open.fetch_sub(1, Ordering::SeqCst);
            });
        }
    });
}

/// The file name of the asking program, for the question.
fn program_of(pid: u32) -> String {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() { return "?".into() }
        let mut path = [0u16; 1024];
        let mut len = path.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, path.as_mut_ptr(), &mut len);
        CloseHandle(process);
        if ok == 0 { return "?".into() }
        String::from_utf16_lossy(&path[..len as usize]).rsplit('\\').next().unwrap_or("?").chars().take(60).collect()
    }
}

// ---- Lite as the host ----

pub struct Lite(pub tauri::AppHandle);

impl Lite {
    /// Runs our own line in the server's page (only while it shows the saved server) and returns its value.
    fn page(&self, script: &str) -> Option<Value> {
        use tauri::Manager;
        use webview2_com::ExecuteScriptCompletedHandler;
        use windows::core::HSTRING;
        let site = self.0.get_webview("site")?;
        if !crate::rules::same_server(site.url().ok()?.as_str(), &self.origin(), crate::shell::dev("OBSYDYN_LITE_DEV").is_some()) { return None }
        let (tx, rx) = std::sync::mpsc::channel();
        let script = script.to_string();
        site.with_webview(move |pw| unsafe {
            let Ok(view) = pw.controller().CoreWebView2() else { return };
            let done = ExecuteScriptCompletedHandler::create(Box::new(move |_, result| { let _ = tx.send(result); Ok(()) }));
            let _ = view.ExecuteScript(&HSTRING::from(script), &done);
        }).ok()?;
        serde_json::from_str(&rx.recv_timeout(Duration::from_secs(3)).ok()?).ok()
    }

    /// Ask again and again until the page has its answer (its requests take a moment).
    fn wait(&self, script: &str) -> Option<Value> {
        for _ in 0..50 {
            match self.page(script) { Some(Value::Null) | None => std::thread::sleep(Duration::from_millis(100)), answer => return answer }
        }
        None
    }
}

impl Host for Lite {
    fn origin(&self) -> String { crate::shell::state(&self.0).get().origin }
    fn account(&self) -> Option<Account> {
        self.page("window.__lite?.askAccount?.()");
        let v = self.wait("window.__lite?.account?.() ?? null")?;
        let text = |k: &str| v[k].as_str().map(str::to_string);
        Some(Account { id: text("id")?, username: text("username")?, name: text("name")?, picture: text("picture") })
    }
    fn confirm(&self, program: &str, code: &str, account: &Account) -> bool {
        use crate::shell::{dev, say};
        let lines = [
            say("Ein anderes Programm bei deinem Konto anmelden?", "Sign in another program to your account?").to_string(),
            String::new(),
            say("Programm: {0}", "Program: {0}").replace("{0}", program),
            say("Konto: {0}", "Account: {0}").replace("{0}", &account.name),
            say("Code: {0}. Er muss in dem Programm genauso dastehen.", "Code: {0}. It has to be the same as in that program.").replace("{0}", code),
            String::new(),
            say("Erlaube es nur, wenn du das gerade selbst angefangen hast.", "Allow it only if you just started this yourself.").to_string(),
        ].join("\n");
        // a development build answers by itself and notes what it would have asked
        if let Some(answer) = dev("OBSYDYN_LITE_ANSWER") {
            if let Some(f) = dev("OBSYDYN_LITE_ASKED") { let _ = std::fs::write(f, &lines); }
            return answer == "yes";
        }
        // inside Lite's own window, where a controller can answer it too
        if let Some(id) = self.ticket() {
            let body: Vec<&str> = lines.split('\n').skip(1).filter(|l| !l.is_empty()).collect();
            let title = lines.split('\n').next().unwrap_or_default();
            if let Some(yes) = crate::shell::ask(&self.0, id, title, &body, say("Nicht erlauben", "Do not allow"), say("Erlauben", "Allow"), DIALOG) { return yes }
        }
        // the own page did not come up: the system's box
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNO};
        let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
        let (text, title) = (wide(&lines), wide(crate::shell::NAME));
        // "No" is the button under the finger
        unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_YESNO | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_TOPMOST | MB_SETFOREGROUND) == IDYES }
    }
    fn approve(&self, code: &str) -> bool {
        // `code` has passed valid_code: letters, digits and one dash
        self.page(&format!("window.__lite?.approve?.('{code}')"));
        self.wait("window.__lite?.approved?.() || null").is_some_and(|v| v == "ok")
    }
    fn ticket(&self) -> Option<String> {
        use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
        let mut b = [0u8; 16];
        let ok = unsafe { BCryptGenRandom(std::ptr::null_mut(), b.as_mut_ptr(), 16, BCRYPT_USE_SYSTEM_PREFERRED_RNG) } == 0;
        ok.then(|| b.iter().map(|x| format!("{x:02x}")).collect())
    }
}

/// Started once. A test run listens only where it is told to, never on the real name.
pub fn start(app: &tauri::AppHandle) {
    let name = if crate::shell::dev("OBSYDYN_LITE_DEV").is_some() { crate::shell::dev("OBSYDYN_LITE_PIPE") } else { crate::winuser::pipe_name() };
    if let Some(name) = name { serve(name, std::sync::Arc::new(Lite(app.clone()))); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};
    use std::sync::Mutex;

    const S: &str = "https://hub.example.org";

    struct Fake { start: Instant, later: Cell<u64>, origin: RefCell<String>, user: RefCell<Option<&'static str>>, yes: Cell<bool>, think: Cell<u64>, made: Cell<u32>, approved: RefCell<Vec<String>>, asked: RefCell<Vec<String>> }
    impl Host for Fake {
        fn origin(&self) -> String { self.origin.borrow().clone() }
        fn account(&self) -> Option<Account> { self.user.borrow().map(|u| Account { id: u.into(), name: "Mika".into(), ..Default::default() }) }
        fn confirm(&self, program: &str, code: &str, a: &Account) -> bool {
            self.asked.borrow_mut().push(format!("{program} {code} {}", a.name));
            self.later.set(self.later.get() + self.think.get());
            self.yes.get()
        }
        fn approve(&self, code: &str) -> bool { self.approved.borrow_mut().push(code.into()); true }
        fn now(&self) -> Instant { self.start + Duration::from_secs(self.later.get()) }
        fn ticket(&self) -> Option<String> { self.made.set(self.made.get() + 1); Some(format!("t{}", self.made.get())) }
    }
    fn fake() -> (Mutex<Gate>, Fake) {
        (Mutex::default(), Fake { start: Instant::now(), later: Cell::new(1000), origin: RefCell::new(S.into()), user: RefCell::new(Some("mika")), yes: Cell::new(true), think: Cell::new(1), made: Cell::new(0), approved: Default::default(), asked: Default::default() })
    }
    fn who(g: &Mutex<Gate>, f: &Fake) -> String { answer(g, f, "obsydyn.exe", r#"{"v":1,"op":"who"}"#)["ticket"].as_str().unwrap().into() }
    fn approve(g: &Mutex<Gate>, f: &Fake, ticket: &str, server: &str, user: &str) -> String {
        let line = json!({ "v": 1, "op": "approve", "ticket": ticket, "server": server, "user": user, "code": "BCDF-2345" }).to_string();
        let v = answer(g, f, "obsydyn.exe", &line);
        if v["ok"] == true { "ok".into() } else { v["error"].as_str().unwrap().into() }
    }

    #[test]
    fn asked_then_approved_once() {
        let (g, f) = fake();
        let t = who(&g, &f);
        assert_eq!(approve(&g, &f, &t, S, "mika"), "ok");
        assert_eq!(*f.asked.borrow(), ["obsydyn.exe BCDF-2345 Mika"]);
        assert_eq!(approve(&g, &f, &t, S, "mika"), "ticket", "a replay");
        assert_eq!(approve(&g, &f, "invented", S, "mika"), "ticket");
        assert_eq!(f.approved.borrow().len(), 1);
    }

    #[test]
    fn nothing_without_the_persons_yes() {
        let (g, f) = fake();
        f.yes.set(false);
        assert_eq!(approve(&g, &f, &who(&g, &f), S, "mika"), "refused");
        f.yes.set(true);
        f.think.set(120);
        assert_eq!(approve(&g, &f, &who(&g, &f), S, "mika"), "expired", "answered too late");
        assert!(f.approved.borrow().is_empty());
    }

    #[test]
    fn old_ticket_other_server_other_account() {
        let (g, f) = fake();
        let t = who(&g, &f);
        f.later.set(f.later.get() + 61);
        assert_eq!(approve(&g, &f, &t, S, "mika"), "expired");
        assert_eq!(approve(&g, &f, &who(&g, &f), "https://evil.example", "mika"), "server");
        assert_eq!(approve(&g, &f, &who(&g, &f), S, "someoneelse"), "changed");
        assert!(f.asked.borrow().is_empty(), "the person is not even bothered");
        *f.user.borrow_mut() = None;
        assert_eq!(answer(&g, &f, "x", r#"{"v":1,"op":"who"}"#)["error"], "nobody");
        for junk in ["", "{}", r#"{"v":2,"op":"who"}"#, r#"{"v":1,"op":"token"}"#] { assert_eq!(answer(&g, &f, "x", junk)["ok"], false, "{junk}"); }
    }

    #[test]
    fn not_more_than_a_few_questions() {
        let (g, f) = fake();
        for _ in 0..ASKS { assert_eq!(approve(&g, &f, &who(&g, &f), S, "mika"), "ok"); }
        assert_eq!(approve(&g, &f, &who(&g, &f), S, "mika"), "rate");
        f.later.set(f.later.get() + 601);
        assert_eq!(approve(&g, &f, &who(&g, &f), S, "mika"), "ok");
    }
}
