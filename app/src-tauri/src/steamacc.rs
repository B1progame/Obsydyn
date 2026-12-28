//! A personal Steam account per profile, switched the way Steam itself and the established account
//! switchers do it (see docs/research/steam-accounts.md): Steam is closed with `steam -shutdown`, the
//! account it should sign in as is written to `AutoLoginUser` (registry on Windows, `registry.vdf` on
//! Linux), and Steam is started again. Only accounts Steam already remembers on this PC can be switched
//! to: `loginusers.vdf` lists them, and holds no password or token. Obsydyn never asks for or stores one.
use serde::Serialize;
use std::path::PathBuf;
use std::time::{Duration, Instant};

/// SteamID64 of an account with account id 0; a SteamID64 minus this is the 32-bit account id.
const BASE: u64 = 76561197960265728;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Remembered {
    pub steamid: String,
    /// the sign-in name
    pub account: String,
    /// the name friends see
    pub persona: String,
    /// "Remember me" was ticked: Steam can sign in without a password
    pub remembered: bool,
    pub most_recent: bool,
}

// ---- Valve's text key-values (loginusers.vdf, registry.vdf) ----

#[derive(Debug, Clone, PartialEq)]
pub enum Vdf { Str(String), Map(Vec<(String, Vdf)>) }

fn tokens(t: &str) -> Vec<String> {
    // a quoted string, or `{` and `}` on their own
    let (mut out, mut it) = (Vec::new(), t.chars().peekable());
    while let Some(c) = it.next() {
        match c {
            '"' => {
                let mut s = String::new();
                while let Some(c) = it.next() {
                    match c {
                        '\\' => match it.next() { Some('n') => s.push('\n'), Some('t') => s.push('\t'), Some(o) => s.push(o), None => break },
                        '"' => break,
                        o => s.push(o),
                    }
                }
                out.push(format!("s{s}"));
            }
            '{' => out.push("{".into()),
            '}' => out.push("}".into()),
            '/' if it.peek() == Some(&'/') => { while let Some(&n) = it.peek() { if n == '\n' { break } it.next(); } }
            _ => {}
        }
    }
    out
}

fn map(tok: &[String], i: &mut usize, depth: u32) -> Vec<(String, Vdf)> {
    let mut out = Vec::new();
    while *i < tok.len() {
        let t = &tok[*i];
        if t == "}" { *i += 1; return out }
        let Some(key) = t.strip_prefix('s') else { *i += 1; continue };
        *i += 1;
        match tok.get(*i).map(String::as_str) {
            Some("{") if depth < 24 => { *i += 1; out.push((key.to_string(), Vdf::Map(map(tok, i, depth + 1)))) }
            Some(v) if v.starts_with('s') => { out.push((key.to_string(), Vdf::Str(v[1..].to_string()))); *i += 1 }
            _ => {}
        }
    }
    out
}

pub fn parse_vdf(text: &str) -> Vdf {
    let tok = tokens(text);
    let mut i = 0;
    Vdf::Map(map(&tok, &mut i, 0))
}

impl Vdf {
    pub fn get(&self, key: &str) -> Option<&Vdf> {
        match self { Vdf::Map(v) => v.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v), _ => None }
    }
    pub fn text(&self) -> Option<&str> { match self { Vdf::Str(s) => Some(s), _ => None } }
    fn path(&self, p: &[&str]) -> Option<&Vdf> { p.iter().try_fold(self, |v, k| v.get(k)) }
}

/// The accounts Steam remembers on this PC, from `loginusers.vdf` (names, SteamIDs, persona names).
pub fn parse_loginusers(text: &str) -> Vec<Remembered> {
    let root = parse_vdf(text);
    let Some(Vdf::Map(users)) = root.get("users") else { return vec![] };
    users.iter().filter_map(|(id, u)| {
        if id.len() != 17 || !id.chars().all(|c| c.is_ascii_digit()) { return None }
        let f = |k: &str| u.get(k).and_then(Vdf::text).unwrap_or_default().to_string();
        let account = f("AccountName");
        if !valid_account(&account) { return None }
        Some(Remembered { steamid: id.clone(), persona: Some(f("PersonaName")).filter(|p| !p.is_empty()).unwrap_or_else(|| account.clone()), account, remembered: f("RememberPassword") == "1", most_recent: f("MostRecent") == "1" })
    }).collect()
}

/// Steam sign-in names: letters, digits and underscores. Anything else is never passed on.
pub fn valid_account(a: &str) -> bool { (2..=64).contains(&a.len()) && a.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') }

pub fn account_id(steamid: &str) -> Option<u64> { steamid.parse::<u64>().ok().and_then(|s| s.checked_sub(BASE)) }

/// Sets (or adds) one value in a text key-values file, inside the section `path`. None when the section
/// does not exist. Everything else in the file is kept as it was.
pub fn set_value(text: &str, path: &[&str], key: &str, value: &str) -> Option<String> {
    let lines: Vec<&str> = text.split('\n').collect();
    let mut stack: Vec<String> = Vec::new();
    let mut pending: Option<String> = None;
    let on_path = |s: &Vec<String>| s.len() == path.len() && s.iter().zip(path).all(|(a, b)| a.eq_ignore_ascii_case(b));
    for (n, raw) in lines.iter().enumerate() {
        let l = raw.trim();
        if l == "{" { if let Some(p) = pending.take() { stack.push(p) } continue }
        if l == "}" {
            if on_path(&stack) {
                // end of the section without the key: add it before the closing brace
                let indent = "\t".repeat(stack.len() + 1);
                let mut out: Vec<String> = lines[..n].iter().map(|s| s.to_string()).collect();
                out.push(format!("{indent}\"{key}\"\t\t\"{value}\""));
                out.extend(lines[n..].iter().map(|s| s.to_string()));
                return Some(out.join("\n"));
            }
            stack.pop();
            continue;
        }
        let q: Vec<&str> = l.split('"').collect();
        // "key" on its own line opens a section; "key" "value" is a pair
        if q.len() == 3 && q[0].trim().is_empty() && q[2].trim().is_empty() { pending = Some(q[1].to_string()); continue }
        if q.len() >= 5 && on_path(&stack) && q[1].eq_ignore_ascii_case(key) {
            let indent: String = raw.chars().take_while(|c| c.is_whitespace()).collect();
            let mut out: Vec<String> = lines.iter().map(|s| s.to_string()).collect();
            out[n] = format!("{indent}\"{}\"\t\t\"{value}\"", q[1]);
            return Some(out.join("\n"));
        }
    }
    None
}

/// Marks one account as the most recent one in loginusers.vdf, the others not (Steam reads this too).
pub fn set_most_recent(text: &str, steamid: &str) -> String {
    let mut cur = String::new();
    text.split('\n').map(|raw| {
        let q: Vec<&str> = raw.split('"').collect();
        if q.len() == 3 && q[1].len() == 17 && q[1].chars().all(|c| c.is_ascii_digit()) { cur = q[1].to_string() }
        if q.len() >= 5 && q[1].eq_ignore_ascii_case("MostRecent") && !cur.is_empty() {
            let indent: String = raw.chars().take_while(|c| c.is_whitespace()).collect();
            return format!("{indent}\"MostRecent\"\t\t\"{}\"", if cur == steamid { "1" } else { "0" });
        }
        raw.to_string()
    }).collect::<Vec<_>>().join("\n")
}

// ---- Steam on this PC ----

/// The folders of Steam installs on this PC that have a loginusers.vdf.
fn roots() -> Vec<PathBuf> { crate::sources::steam_roots().into_iter().filter(|r| r.join("config/loginusers.vdf").is_file()).collect() }

/// The accounts Steam remembers here, the most recent first.
pub fn remembered() -> Vec<Remembered> {
    let mut all: Vec<Remembered> = Vec::new();
    for r in roots() {
        for a in std::fs::read_to_string(r.join("config/loginusers.vdf")).map(|t| parse_loginusers(&t)).unwrap_or_default() {
            if !all.iter().any(|x| x.steamid == a.steamid) { all.push(a) }
        }
    }
    all.sort_by_key(|a| !a.most_recent);
    all
}

#[cfg(windows)]
fn reg(args: &[&str]) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let o = std::process::Command::new("reg").args(args).creation_flags(0x0800_0000).output().ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
}

/// The value of `name` in `reg query` output: "    AutoLoginUser    REG_SZ    someone".
pub fn parse_reg_value(out: &str, name: &str) -> Option<String> {
    out.lines().find_map(|l| {
        let mut p = l.split_whitespace();
        if p.next()?.eq_ignore_ascii_case(name) { p.next()?; let v: Vec<&str> = p.collect(); Some(v.join(" ")) } else { None }
    })
}

/// A REG_DWORD as printed by `reg query`: 0x1b7a25d.
pub fn parse_dword(v: &str) -> Option<u64> { u64::from_str_radix(v.trim().trim_start_matches("0x"), 16).ok() }

#[cfg_attr(windows, allow(dead_code))]
fn registry_vdf() -> Option<PathBuf> {
    let h = crate::sources::home();
    [h.join(".steam/registry.vdf"), h.join(".var/app/com.valvesoftware.Steam/.steam/registry.vdf"), h.join(".local/share/Steam/registry.vdf")].into_iter().find(|p| p.is_file())
}

const REG_PATH: [&str; 5] = ["Registry", "HKCU", "Software", "Valve", "Steam"];

/// The Steam game running right now (0: none).
pub fn running_app() -> u64 {
    #[cfg(windows)]
    { return reg(&["query", r"HKCU\Software\Valve\Steam", "/v", "RunningAppID"]).and_then(|o| parse_reg_value(&o, "RunningAppID")).and_then(|v| parse_dword(&v)).unwrap_or(0) }
    #[cfg(not(windows))]
    { registry_vdf().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| parse_vdf(&t).path(&["Registry", "HKCU", "Software", "Valve", "Steam", "RunningAppID"])?.text()?.parse().ok()).unwrap_or(0) }
}

/// The 32-bit account id Steam is signed in as right now (0 or None: nobody).
pub fn active_user() -> Option<u64> {
    #[cfg(windows)]
    { return reg(&["query", r"HKCU\Software\Valve\Steam\ActiveProcess", "/v", "ActiveUser"]).and_then(|o| parse_reg_value(&o, "ActiveUser")).and_then(|v| parse_dword(&v)) }
    #[cfg(not(windows))]
    {
        let t = std::fs::read_to_string(registry_vdf()?).ok()?;
        parse_vdf(&t).path(&["Registry", "HKCU", "Software", "Valve", "Steam", "ActiveProcess"])?.get("ActiveUser")?.text()?.parse().ok()
    }
}

pub(crate) fn steam_running() -> bool {
    obsydyn_core::host::program_running(&[if cfg!(windows) { "steam.exe" } else { "steam" }])
}

/// What has to happen before a game of this account can start.
#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Plan { /// Steam is signed in as this account
    Ready, /// Steam has to be switched (closed and started again if it runs)
    Switch, /// Steam does not remember this account: the person signs in once with "Remember me"
    NotRemembered, /// Steam is not installed here
    NoSteam }

/// The account to switch to is `account` (a sign-in name).
pub fn plan(account: &str) -> (Plan, Option<Remembered>) {
    if roots().is_empty() { return (Plan::NoSteam, None) }
    let Some(a) = remembered().into_iter().find(|a| a.account.eq_ignore_ascii_case(account)) else { return (Plan::NotRemembered, None) };
    if !a.remembered { return (Plan::NotRemembered, Some(a)) }
    let id = account_id(&a.steamid);
    if steam_running() && id.is_some() && active_user() == id { return (Plan::Ready, Some(a)) }
    (Plan::Switch, Some(a))
}

/// The Steam program to run on this PC.
fn steam_command() -> Option<std::process::Command> {
    #[cfg(windows)]
    {
        let p = reg(&["query", r"HKCU\Software\Valve\Steam", "/v", "SteamExe"]).and_then(|o| parse_reg_value(&o, "SteamExe")).map(PathBuf::from).filter(|p| p.is_file())
            .or_else(|| roots().into_iter().map(|r| r.join("steam.exe")).find(|p| p.is_file()))?;
        let mut c = std::process::Command::new(p);
        { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
        Some(c)
    }
    #[cfg(not(windows))]
    {
        let flatpak = roots().iter().any(|r| r.to_string_lossy().contains("com.valvesoftware.Steam")) && !PathBuf::from("/usr/bin/steam").exists();
        Some(if flatpak { let mut c = obsydyn_core::host::command("flatpak"); c.args(["run", "com.valvesoftware.Steam"]); c } else { obsydyn_core::host::command("steam") })
    }
}

/// Opens Steam as it is, so the person can sign in to an account once with "Remember me" ticked.
pub fn open() -> Result<(), String> {
    let mut c = steam_command().ok_or("Steam was not found on this PC")?;
    c.spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn write_account(a: &Remembered) -> Result<(), String> {
    #[cfg(windows)]
    {
        reg(&["add", r"HKCU\Software\Valve\Steam", "/v", "AutoLoginUser", "/t", "REG_SZ", "/d", &a.account, "/f"]).ok_or("Could not set the Steam account")?;
        reg(&["add", r"HKCU\Software\Valve\Steam", "/v", "RememberPassword", "/t", "REG_DWORD", "/d", "1", "/f"]).ok_or("Could not set the Steam account")?;
    }
    #[cfg(not(windows))]
    {
        let p = registry_vdf().ok_or("Steam's registry.vdf was not found")?;
        let t = std::fs::read_to_string(&p).map_err(|e| e.to_string())?;
        let t = set_value(&t, &REG_PATH, "AutoLoginUser", &a.account).ok_or("Steam's registry.vdf has no Steam section")?;
        let t = set_value(&t, &REG_PATH, "RememberPassword", "1").unwrap_or(t);
        std::fs::write(&p, t).map_err(|e| e.to_string())?;
    }
    // Steam also looks at which account is the most recent one
    for r in roots() {
        let f = r.join("config/loginusers.vdf");
        if let Ok(t) = std::fs::read_to_string(&f) { let n = set_most_recent(&t, &a.steamid); if n != t { let _ = std::fs::write(&f, n); } }
    }
    Ok(())
}

/// Switches Steam to the account: closes it cleanly, sets the account, starts it and waits until it is
/// signed in. `progress` gets a percent and what is happening. Never kills Steam.
pub fn switch(a: &Remembered, progress: &dyn Fn(u32, &'static str)) -> Result<(), String> {
    let wait = |until: Duration, mut done: Box<dyn FnMut() -> bool + '_>| { let t = Instant::now(); while t.elapsed() < until { if done() { return true } std::thread::sleep(Duration::from_millis(500)) } done() };
    if steam_running() {
        progress(10, "Closing Steam");
        let mut c = steam_command().ok_or("Steam was not found on this PC")?;
        c.arg("-shutdown").spawn().map_err(|e| e.to_string())?;
        if !wait(Duration::from_secs(45), Box::new(|| !steam_running())) { return Err("Steam did not close. Close it yourself, then try again.".into()) }
        // Steam writes its files while it closes
        std::thread::sleep(Duration::from_secs(2));
    }
    progress(35, "Choosing the account");
    write_account(a)?;
    progress(50, "Starting Steam");
    let mut c = steam_command().ok_or("Steam was not found on this PC")?;
    c.arg("-silent").spawn().map_err(|e| e.to_string())?;
    progress(65, "Signing in");
    let id = account_id(&a.steamid);
    if !wait(Duration::from_secs(90), Box::new(|| id.is_some() && active_user() == id)) {
        return Err(format!("Steam did not sign in as {}. Open Steam once, sign in with \"Remember me\" ticked, then try again.", a.persona));
    }
    progress(95, "Almost there");
    // the client needs a moment after sign-in before it takes a game
    std::thread::sleep(Duration::from_secs(3));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOGINUSERS: &str = "\"users\"\n{\n\t\"76561198000000001\"\n\t{\n\t\t\"AccountName\"\t\t\"mama_steam\"\n\t\t\"PersonaName\"\t\t\"Mama\"\n\t\t\"RememberPassword\"\t\t\"1\"\n\t\t\"WantsOfflineMode\"\t\t\"0\"\n\t\t\"MostRecent\"\t\t\"0\"\n\t\t\"Timestamp\"\t\t\"1700000000\"\n\t}\n\t\"76561198000000002\"\n\t{\n\t\t\"AccountName\"\t\t\"kid_one\"\n\t\t\"PersonaName\"\t\t\"Kiddo \\\"K\\\"\"\n\t\t\"RememberPassword\"\t\t\"0\"\n\t\t\"MostRecent\"\t\t\"1\"\n\t}\n}\n";

    #[test]
    fn reads_the_remembered_accounts() {
        let l = parse_loginusers(LOGINUSERS);
        assert_eq!(l.len(), 2);
        assert_eq!((l[0].steamid.as_str(), l[0].account.as_str(), l[0].persona.as_str(), l[0].remembered, l[0].most_recent), ("76561198000000001", "mama_steam", "Mama", true, false));
        assert_eq!(l[1].persona, "Kiddo \"K\"");
        assert!(!l[1].remembered && l[1].most_recent);
        assert!(parse_loginusers("garbage").is_empty());
    }

    #[test]
    fn rejects_account_names_that_are_not_steams() {
        assert!(valid_account("mama_steam") && !valid_account("a b") && !valid_account("x\"; calc") && !valid_account(""));
        let bad = "\"users\" { \"76561198000000003\" { \"AccountName\" \"a&b\" } }";
        assert!(parse_loginusers(bad).is_empty());
    }

    #[test]
    fn steamid_to_account_id() {
        assert_eq!(account_id("76561197960265729"), Some(1));
        assert_eq!(account_id("76561198000000001"), Some(76561198000000001 - 76561197960265728));
        assert_eq!(account_id("nope"), None);
    }

    #[test]
    fn marks_the_most_recent_account() {
        let t = set_most_recent(LOGINUSERS, "76561198000000001");
        let l = parse_loginusers(&t);
        assert!(l[0].most_recent && !l[1].most_recent);
        assert!(t.contains("\"Timestamp\""));
    }

    const REGISTRY: &str = "\"Registry\"\n{\n\t\"HKCU\"\n\t{\n\t\t\"Software\"\n\t\t{\n\t\t\t\"Valve\"\n\t\t\t{\n\t\t\t\t\"Steam\"\n\t\t\t\t{\n\t\t\t\t\t\"AutoLoginUser\"\t\t\"old_name\"\n\t\t\t\t\t\"language\"\t\t\"german\"\n\t\t\t\t\t\"ActiveProcess\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"ActiveUser\"\t\t\"1234\"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n";

    #[test]
    fn sets_the_auto_login_user_in_registry_vdf() {
        let t = set_value(REGISTRY, &REG_PATH, "AutoLoginUser", "mama_steam").unwrap();
        assert!(t.contains("\"AutoLoginUser\"\t\t\"mama_steam\"") && !t.contains("old_name"));
        assert!(t.contains("\"language\"\t\t\"german\"") && t.contains("\"ActiveUser\"\t\t\"1234\""));
        // a missing value is added inside the Steam section, not inside a sub-section
        let t2 = set_value(REGISTRY, &REG_PATH, "RememberPassword", "1").unwrap();
        let v = parse_vdf(&t2);
        assert_eq!(v.path(&REG_PATH).and_then(|s| s.get("RememberPassword")).and_then(Vdf::text), Some("1"));
        assert!(v.path(&REG_PATH).and_then(|s| s.get("ActiveProcess")).and_then(|s| s.get("RememberPassword")).is_none());
        assert_eq!(parse_vdf(&t).path(&REG_PATH).and_then(|s| s.get("ActiveProcess")).and_then(|s| s.get("ActiveUser")).and_then(Vdf::text), Some("1234"));
        assert!(set_value("\"Registry\" { }", &REG_PATH, "AutoLoginUser", "x").is_none());
    }

    #[test]
    fn reads_reg_query_output() {
        let out = "\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\\ActiveProcess\r\n    ActiveUser    REG_DWORD    0x1b7a25d\r\n    SteamClientDll    REG_SZ    C:\\Program Files (x86)\\Steam\\steamclient.dll\r\n\r\n";
        assert_eq!(parse_dword(&parse_reg_value(out, "ActiveUser").unwrap()), Some(0x1b7a25d));
        assert_eq!(parse_reg_value(out, "SteamClientDll").as_deref(), Some("C:\\Program Files (x86)\\Steam\\steamclient.dll"));
        assert_eq!(parse_reg_value(out, "Nothing"), None);
        assert_eq!(parse_dword("0x0"), Some(0));
    }
}
