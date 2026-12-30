//! Wi-Fi and wired network inside Obsydyn: the connection, a list of networks, connect, forget, and Wi-Fi on or off.
//! Windows: the Native Wifi API (WlanScan, WlanGetAvailableNetworkList, WlanSetProfile, WlanConnect) and the Radio API.
//! Linux: NetworkManager through nmcli.
//! The password goes straight to the system (a profile in memory on Windows, nmcli's standard input on Linux).
//! It is never written to a file, never logged and never part of an error message.
//! Where the system will not do something, the error is exactly `system`: the app then opens the system page.

// the text parsers below are what Linux uses; on Windows only their tests do
#![cfg_attr(windows, allow(dead_code))]

use serde::Serialize;

pub const SYSTEM: &str = "system";

#[derive(Serialize, Clone, PartialEq, Debug, Default)]
pub struct WifiNet {
    pub ssid: String,
    /// 0..100
    pub signal: u8,
    pub secure: bool,
    pub connected: bool,
    /// the system already has a saved profile for it (no password needed)
    pub known: bool,
}

#[derive(Serialize, Clone, PartialEq, Debug, Default)]
pub struct Wired {
    pub present: bool,
    pub connected: bool,
    pub name: String,
}

#[derive(Serialize, Default, Debug)]
pub struct NetInfo {
    pub wifi_present: bool,
    pub wifi_on: bool,
    pub ssid: Option<String>,
    pub signal: Option<u8>,
    pub wired: Wired,
    pub networks: Vec<WifiNet>,
}

// ------------------------------------------------------------ text parsing (nmcli), used on Linux and tested everywhere

/// nmcli's terse format separates fields with `:` and escapes a literal `:` or `\` with a backslash.
pub fn split_terse(line: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut esc = false;
    for c in line.chars() {
        if esc { out.last_mut().unwrap().push(c); esc = false }
        else if c == '\\' { esc = true }
        else if c == ':' { out.push(String::new()) }
        else { out.last_mut().unwrap().push(c) }
    }
    out
}

/// `nmcli -t -f IN-USE,SSID,SIGNAL,SECURITY dev wifi list`: strongest entry per name, the connected one first.
pub fn parse_wifi_list(out: &str, known: &[String]) -> Vec<WifiNet> {
    let mut v: Vec<WifiNet> = Vec::new();
    for line in out.lines() {
        let f = split_terse(line);
        if f.len() < 4 { continue }
        let ssid = f[1].trim().to_string();
        if ssid.is_empty() { continue }
        let signal = f[2].trim().parse::<u8>().unwrap_or(0).min(100);
        let sec = f[3].trim();
        let net = WifiNet { known: known.iter().any(|k| *k == ssid), secure: !sec.is_empty() && sec != "--", connected: f[0].trim() == "*", signal, ssid };
        match v.iter_mut().find(|n| n.ssid == net.ssid) {
            Some(old) => { if net.connected || (!old.connected && net.signal > old.signal) { let keep = old.connected || net.connected; *old = WifiNet { connected: keep, ..net } } }
            None => v.push(net),
        }
    }
    v.sort_by(|a, b| b.connected.cmp(&a.connected).then(b.signal.cmp(&a.signal)).then(a.ssid.to_lowercase().cmp(&b.ssid.to_lowercase())));
    v
}

/// `nmcli -t -f DEVICE,TYPE,STATE,CONNECTION dev`: (wifi present, wired)
pub fn parse_devices(out: &str) -> (bool, Wired) {
    let mut wifi = false;
    let mut wired = Wired::default();
    for line in out.lines() {
        let f = split_terse(line);
        if f.len() < 3 { continue }
        match f[1].as_str() {
            "wifi" => wifi = true,
            "ethernet" => {
                let up = f[2].starts_with("connected") && !f[2].contains("dis");
                if !wired.present || (up && !wired.connected) {
                    wired = Wired { present: true, connected: up, name: f.get(3).cloned().unwrap_or_default() };
                }
            }
            _ => {}
        }
    }
    (wifi, wired)
}

/// `nmcli -t -f NAME,TYPE connection show`: the names of saved Wi-Fi connections
pub fn parse_known(out: &str) -> Vec<String> {
    out.lines().filter_map(|l| { let f = split_terse(l); (f.len() >= 2 && f[1] == "802-11-wireless").then(|| f[0].clone()) }).collect()
}

/// The profile Windows needs to connect: WPA2 or WPA3 with a password, or an open network.
/// The password is escaped for XML and only lives in the string that goes to the system call.
pub fn profile_xml(ssid: &str, password: Option<&str>, wpa3: bool) -> String {
    let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;");
    let sec = match password {
        None => "<authEncryption><authentication>open</authentication><encryption>none</encryption><useOneX>false</useOneX></authEncryption>".to_string(),
        Some(p) => format!(
            "<authEncryption><authentication>{}</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption><sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>{}</keyMaterial></sharedKey>",
            if wpa3 { "WPA3SAE" } else { "WPA2PSK" }, esc(p)),
    };
    let name = esc(ssid);
    let hex: String = ssid.bytes().map(|b| format!("{b:02X}")).collect();
    format!(
        "<?xml version=\"1.0\"?><WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><name>{name}</name><SSIDConfig><SSID><hex>{hex}</hex><name>{name}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security>{sec}</security></MSM></WLANProfile>")
}

/// A name that is safe to hand to a program as one argument
pub fn safe_ssid(s: &str) -> bool { !s.is_empty() && s.len() <= 32 && !s.starts_with('-') && !s.contains('\0') }

// ------------------------------------------------------------ Windows

#[cfg(windows)]
mod imp {
    use super::*;
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::NetworkManagement::WiFi::*;
    use windows_sys::Win32::NetworkManagement::IpHelper::{FreeMibTable, GetIfTable2, MIB_IF_TABLE2};
    use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};

    struct Handle(*mut c_void);
    impl Drop for Handle { fn drop(&mut self) { unsafe { WlanCloseHandle(self.0, null()); } } }
    fn open() -> Option<Handle> {
        let mut ver = 0u32;
        let mut h: *mut c_void = null_mut();
        (unsafe { WlanOpenHandle(2, null(), &mut ver, &mut h) } == 0 && !h.is_null()).then_some(Handle(h))
    }
    /// the first Wi-Fi interface
    fn first_if(h: &Handle) -> Option<windows_sys::core::GUID> {
        let mut list: *mut WLAN_INTERFACE_INFO_LIST = null_mut();
        if unsafe { WlanEnumInterfaces(h.0, null(), &mut list) } != 0 || list.is_null() { return None }
        let g = unsafe { if (*list).dwNumberOfItems > 0 { Some((*list).InterfaceInfo[0].InterfaceGuid) } else { None } };
        unsafe { WlanFreeMemory(list as *const c_void) };
        g
    }
    fn ssid_str(s: &DOT11_SSID) -> String { String::from_utf8_lossy(&s.ucSSID[..(s.uSSIDLength as usize).min(32)]).into_owned() }
    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }

    struct Entry { net: WifiNet, wpa3: bool, wep: bool }
    fn list(h: &Handle, g: &windows_sys::core::GUID) -> Vec<Entry> {
        let mut p: *mut WLAN_AVAILABLE_NETWORK_LIST = null_mut();
        if unsafe { WlanGetAvailableNetworkList(h.0, g, 0, null(), &mut p) } != 0 || p.is_null() { return vec![] }
        let mut v: Vec<Entry> = Vec::new();
        unsafe {
            let n = (*p).dwNumberOfItems as usize;
            let items = std::slice::from_raw_parts((*p).Network.as_ptr(), n);
            for it in items {
                let ssid = ssid_str(&it.dot11Ssid);
                if ssid.is_empty() { continue }
                let net = WifiNet {
                    secure: it.bSecurityEnabled != 0,
                    connected: it.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED != 0,
                    known: it.dwFlags & WLAN_AVAILABLE_NETWORK_HAS_PROFILE != 0,
                    signal: it.wlanSignalQuality.min(100) as u8,
                    ssid,
                };
                let e = Entry { net, wpa3: it.dot11DefaultAuthAlgorithm == DOT11_AUTH_ALGO_WPA3_SAE, wep: it.dot11DefaultCipherAlgorithm == DOT11_CIPHER_ALGO_WEP || it.dot11DefaultCipherAlgorithm == DOT11_CIPHER_ALGO_WEP40 || it.dot11DefaultCipherAlgorithm == DOT11_CIPHER_ALGO_WEP104 };
                match v.iter_mut().find(|o| o.net.ssid == e.net.ssid) {
                    Some(o) => { if e.net.signal > o.net.signal { let c = o.net.connected || e.net.connected; let k = o.net.known || e.net.known; *o = e; o.net.connected = c; o.net.known = k } else { o.net.connected |= e.net.connected; o.net.known |= e.net.known } }
                    None => v.push(e),
                }
            }
            WlanFreeMemory(p as *const c_void);
        }
        v.sort_by(|a, b| b.net.connected.cmp(&a.net.connected).then(b.net.signal.cmp(&a.net.signal)));
        v
    }

    fn radio_of(kind: RadioKind) -> Option<Radio> {
        let _ = Radio::RequestAccessAsync().and_then(|o| o.join());
        let all = Radio::GetRadiosAsync().ok()?.join().ok()?;
        all.into_iter().find(|r| r.Kind().ok() == Some(kind))
    }

    pub fn wired() -> Wired {
        let mut w = Wired::default();
        unsafe {
            let mut t: *mut MIB_IF_TABLE2 = null_mut();
            if GetIfTable2(&mut t) != 0 || t.is_null() { return w }
            let n = (*t).NumEntries as usize;
            let rows = std::slice::from_raw_parts((*t).Table.as_ptr(), n);
            for r in rows {
                // Ethernet (6), a real adapter (not a virtual switch or VPN): the first bit of the flags
                if r.Type == 6 && r.InterfaceAndOperStatusFlags._bitfield & 1 != 0 {
                    let up = r.OperStatus == 1;
                    if !w.present || (up && !w.connected) {
                        let d = &r.Description;
                        let len = d.iter().position(|&c| c == 0).unwrap_or(d.len());
                        w = Wired { present: true, connected: up, name: String::from_utf16_lossy(&d[..len]) };
                    }
                }
            }
            FreeMibTable(t as *const c_void);
        }
        w
    }

    pub fn info(scan: bool) -> NetInfo {
        let mut i = NetInfo { wired: wired(), ..Default::default() };
        let Some(h) = open() else { return i };
        let Some(g) = first_if(&h) else { return i };
        i.wifi_present = true;
        i.wifi_on = radio_of(RadioKind::WiFi).map(|r| r.State().ok() == Some(RadioState::On)).unwrap_or(true);
        if !i.wifi_on { return i }
        if scan {
            unsafe { WlanScan(h.0, &g, null(), null(), null()) };
            std::thread::sleep(std::time::Duration::from_millis(2500));
        }
        let l = list(&h, &g);
        if let Some(c) = l.iter().find(|e| e.net.connected) { i.ssid = Some(c.net.ssid.clone()); i.signal = Some(c.net.signal) }
        i.networks = l.into_iter().map(|e| e.net).collect();
        i
    }

    fn state_of(h: &Handle, g: &windows_sys::core::GUID) -> Option<(i32, String)> {
        let mut size = 0u32;
        let mut data: *mut c_void = null_mut();
        if unsafe { WlanQueryInterface(h.0, g, wlan_intf_opcode_current_connection, null(), &mut size, &mut data, null_mut()) } != 0 || data.is_null() { return None }
        let a = data as *const WLAN_CONNECTION_ATTRIBUTES;
        let r = unsafe { ((*a).isState, ssid_str(&(*a).wlanAssociationAttributes.dot11Ssid)) };
        unsafe { WlanFreeMemory(data as *const c_void) };
        Some(r)
    }

    pub fn connect(ssid: &str, password: Option<&str>) -> Result<(), String> {
        let h = open().ok_or("No Wi-Fi adapter")?;
        let g = first_if(&h).ok_or("No Wi-Fi adapter")?;
        let entries = list(&h, &g);
        let e = entries.iter().find(|e| e.net.ssid == ssid).ok_or("That network is not in range any more")?;
        if e.wep { return Err(SYSTEM.into()) }
        let had_profile = e.net.known;
        let name = wide(ssid);
        if !(had_profile && password.is_none()) {
            if e.net.secure && password.is_none() { return Err("This network needs a password".into()) }
            let xml = wide(&profile_xml(ssid, if e.net.secure { password } else { None }, e.wpa3));
            let mut reason = 0u32;
            let r = unsafe { WlanSetProfile(h.0, &g, 0, xml.as_ptr(), null(), 1, null(), &mut reason) };
            if r != 0 { return Err(SYSTEM.into()) }
        }
        let params = WLAN_CONNECTION_PARAMETERS { wlanConnectionMode: wlan_connection_mode_profile, strProfile: name.as_ptr(), pDot11Ssid: null_mut(), pDesiredBssidList: null_mut(), dot11BssType: dot11_BSS_type_infrastructure, dwFlags: 0 };
        if unsafe { WlanConnect(h.0, &g, &params, null()) } != 0 { return Err(SYSTEM.into()) }
        // connecting takes a few seconds: connected (1) to this name, or it fell back to disconnected
        let t0 = std::time::Instant::now();
        let mut seen_trying = false;
        while t0.elapsed().as_secs() < 18 {
            std::thread::sleep(std::time::Duration::from_millis(500));
            match state_of(&h, &g) {
                Some((1, s)) if s == ssid => return Ok(()),
                Some((s, _)) if matches!(s, 3 | 5 | 6 | 7) => seen_trying = true,
                Some((4, _)) | Some((0, _)) | None if seen_trying && t0.elapsed().as_secs() > 3 => break,
                _ => {}
            }
        }
        // a new profile that never worked (wrong password) is not kept
        if !had_profile { unsafe { WlanDeleteProfile(h.0, &g, name.as_ptr(), null()) }; }
        Err(if password.is_some() { "Could not connect. Check the password.".into() } else { "Could not connect.".into() })
    }

    pub fn forget(ssid: &str) -> Result<(), String> {
        let h = open().ok_or("No Wi-Fi adapter")?;
        let g = first_if(&h).ok_or("No Wi-Fi adapter")?;
        let name = wide(ssid);
        if unsafe { WlanDisconnect(h.0, &g, null()) } != 0 { /* not connected: fine */ }
        let r = unsafe { WlanDeleteProfile(h.0, &g, name.as_ptr(), null()) };
        if r == 0 { Ok(()) } else { Err(SYSTEM.into()) }
    }

    pub fn disconnect() -> Result<(), String> {
        let h = open().ok_or("No Wi-Fi adapter")?;
        let g = first_if(&h).ok_or("No Wi-Fi adapter")?;
        if unsafe { WlanDisconnect(h.0, &g, null()) } == 0 { Ok(()) } else { Err(SYSTEM.into()) }
    }

    pub fn wifi_power(on: bool) -> Result<(), String> {
        let r = radio_of(RadioKind::WiFi).ok_or("No Wi-Fi adapter")?;
        let acc = Radio::RequestAccessAsync().and_then(|o| o.join()).map_err(|_| SYSTEM.to_string())?;
        if acc != RadioAccessStatus::Allowed { return Err(SYSTEM.into()) }
        let st = r.SetStateAsync(if on { RadioState::On } else { RadioState::Off }).and_then(|o| o.join()).map_err(|_| SYSTEM.to_string())?;
        if st == RadioAccessStatus::Allowed { Ok(()) } else { Err(SYSTEM.into()) }
    }
}

// ------------------------------------------------------------ Linux

#[cfg(not(windows))]
mod imp {
    use super::*;
    use std::io::Write;
    use std::process::Stdio;

    /// nmcli translates its words ("enabled", "connected"), also in terse mode; they are read here in English.
    /// UTF-8 keeps network names whole. `env` on the command would not reach the host from a Flatpak.
    fn nmcli(args: &[&str]) -> std::process::Command {
        obsydyn_core::host::command_in("nmcli", args, None, &[("LC_ALL".to_string(), "C.UTF-8".to_string())])
    }

    fn out(args: &[&str]) -> Option<String> {
        let o = nmcli(args).output().ok()?;
        o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
    }

    pub fn info(scan: bool) -> NetInfo {
        let mut i = NetInfo::default();
        let Some(devs) = out(&["-t", "-f", "DEVICE,TYPE,STATE,CONNECTION", "dev"]) else { return i };
        let (wifi, wired) = parse_devices(&devs);
        i.wifi_present = wifi;
        i.wired = wired;
        if !wifi { return i }
        i.wifi_on = out(&["radio", "wifi"]).map(|s| s.trim() == "enabled").unwrap_or(true);
        if !i.wifi_on { return i }
        let known = out(&["-t", "-f", "NAME,TYPE", "connection", "show"]).map(|s| parse_known(&s)).unwrap_or_default();
        let rescan = if scan { "yes" } else { "auto" };
        if let Some(l) = out(&["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list", "--rescan", rescan]) {
            i.networks = parse_wifi_list(&l, &known);
            if let Some(c) = i.networks.iter().find(|n| n.connected) { i.ssid = Some(c.ssid.clone()); i.signal = Some(c.signal) }
        }
        i
    }

    pub fn connect(ssid: &str, password: Option<&str>) -> Result<(), String> {
        if !safe_ssid(ssid) { return Err(SYSTEM.into()) }
        let mut cmd = nmcli(&["--ask", "dev", "wifi", "connect", ssid]);
        // --ask: nmcli reads the password from its standard input, so it never shows up in the process list
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = cmd.spawn().map_err(|_| SYSTEM.to_string())?;
        if let Some(mut si) = child.stdin.take() { if let Some(p) = password { let _ = writeln!(si, "{p}"); } }
        let o = child.wait_with_output().map_err(|_| SYSTEM.to_string())?;
        if o.status.success() { return Ok(()) }
        let err = String::from_utf8_lossy(&o.stderr).to_lowercase();
        // a bad password never goes into the message
        if err.contains("secrets were required") || err.contains("password") || err.contains("802-1x") { Err("Could not connect. Check the password.".into()) }
        else if err.contains("no network with ssid") { Err("That network is not in range any more".into()) }
        else { Err("Could not connect.".into()) }
    }

    pub fn forget(ssid: &str) -> Result<(), String> {
        if !safe_ssid(ssid) { return Err(SYSTEM.into()) }
        out(&["connection", "delete", "id", ssid]).map(|_| ()).ok_or_else(|| SYSTEM.to_string())
    }

    pub fn disconnect() -> Result<(), String> {
        let devs = out(&["-t", "-f", "DEVICE,TYPE,STATE", "dev"]).ok_or(SYSTEM)?;
        let d = devs.lines().map(split_terse).find(|f| f.len() >= 2 && f[1] == "wifi").ok_or(SYSTEM)?;
        out(&["dev", "disconnect", &d[0]]).map(|_| ()).ok_or_else(|| SYSTEM.to_string())
    }

    pub fn wifi_power(on: bool) -> Result<(), String> {
        out(&["radio", "wifi", if on { "on" } else { "off" }]).map(|_| ()).ok_or_else(|| SYSTEM.to_string())
    }
}

/// `scan`: ask the adapter to look again (takes a few seconds), otherwise the list the system already has
pub fn info(scan: bool) -> NetInfo { imp::info(scan) }
pub fn connect(ssid: &str, password: Option<&str>) -> Result<(), String> { imp::connect(ssid, password) }
pub fn forget(ssid: &str) -> Result<(), String> { imp::forget(ssid) }
pub fn disconnect() -> Result<(), String> { imp::disconnect() }
pub fn wifi_power(on: bool) -> Result<(), String> { imp::wifi_power(on) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terse_fields_keep_escaped_colons() {
        assert_eq!(split_terse(r"*:My\:Net:78:WPA2"), vec!["*", "My:Net", "78", "WPA2"]);
        assert_eq!(split_terse(r"a\\b::c"), vec![r"a\b", "", "c"]);
    }

    #[test]
    fn wifi_list_keeps_the_strongest_and_the_connected() {
        let out = " :Cafe:40:WPA2\n *:Home:71:WPA2 WPA3\n :Home:88:WPA2 WPA3\n :Open Guest:55:\n :Hidden\\::20:--\n ::90:WPA2\n";
        let l = parse_wifi_list(out, &["Home".to_string()]);
        assert_eq!(l.iter().map(|n| n.ssid.as_str()).collect::<Vec<_>>(), vec!["Home", "Open Guest", "Cafe", "Hidden:"]);
        assert!(l[0].connected && l[0].known && l[0].secure);
        // the connected access point keeps its own signal, even when another one of the same name is stronger
        assert_eq!(l[0].signal, 71);
        assert!(!l[1].secure);
        assert!(!l[3].secure);
    }

    #[test]
    fn devices_find_wifi_and_cable() {
        let (wifi, wired) = parse_devices("wlp3s0:wifi:connected:Home\nenp2s0:ethernet:unavailable:\nlo:loopback:connected (externally):lo\n");
        assert!(wifi);
        assert_eq!(wired, Wired { present: true, connected: false, name: String::new() });
        let (_, wired) = parse_devices("enp2s0:ethernet:connected:Wired connection 1\n");
        assert!(wired.connected);
        assert_eq!(wired.name, "Wired connection 1");
        let (wifi, wired) = parse_devices("");
        assert!(!wifi && !wired.present);
    }

    #[test]
    fn known_networks_are_only_wifi_profiles() {
        assert_eq!(parse_known("Home:802-11-wireless\nWired connection 1:802-3-ethernet\nLab\\:2:802-11-wireless\n"), vec!["Home", "Lab:2"]);
    }

    #[test]
    fn profile_escapes_the_password_and_the_name() {
        let x = profile_xml("A&B", Some("p<w>\"'"), false);
        assert!(x.contains("<name>A&amp;B</name>"));
        assert!(x.contains("<keyMaterial>p&lt;w&gt;&quot;&apos;</keyMaterial>"));
        assert!(x.contains("WPA2PSK"));
        assert!(profile_xml("x", Some("p"), true).contains("WPA3SAE"));
        let open = profile_xml("x", None, false);
        assert!(open.contains("<authentication>open</authentication>") && !open.contains("keyMaterial"));
    }

    #[test]
    fn names_that_look_like_options_are_refused() {
        assert!(safe_ssid("Home"));
        assert!(!safe_ssid("-h"));
        assert!(!safe_ssid(""));
        assert!(!safe_ssid(&"x".repeat(33)));
    }
}
