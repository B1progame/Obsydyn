//! Bluetooth inside Obsydyn: paired and nearby devices with a type, pair, connect, disconnect, forget, and on or off.
//! Windows: WinRT Windows.Devices.Enumeration (DeviceInformation and its pairing) and Windows.Devices.Radios.
//! Linux: BlueZ through bluetoothctl.
//! Where the system will not do something without its own window (a keyboard that wants a PIN typed,
//! disconnecting on Windows), the error is exactly `system`: the app then opens the system page.

// the text parsers below are what Linux uses; on Windows only their tests do
#![cfg_attr(windows, allow(dead_code))]

use serde::Serialize;

pub const SYSTEM: &str = "system";

#[derive(Serialize, Clone, PartialEq, Debug, Default)]
pub struct BtDevice {
    /// the address on Linux, the system's device id on Windows
    pub id: String,
    pub name: String,
    /// controller, headset, speaker, keyboard, mouse, phone, computer, other
    pub kind: String,
    pub paired: bool,
    pub connected: bool,
    /// signal in dBm, when the system gives it
    pub rssi: Option<i32>,
}

#[derive(Serialize, Default, Debug)]
pub struct BtInfo {
    pub present: bool,
    pub on: bool,
    pub devices: Vec<BtDevice>,
}

// ------------------------------------------------------------ type of a device

/// From BlueZ's icon name (input-gaming, audio-headset) or, failing that, from the name the device gives itself.
pub fn kind_from(icon: &str, name: &str) -> &'static str {
    let n = name.to_lowercase();
    let pad = ["controller", "dualsense", "dualshock", "gamepad", "joy-con", "joycon", "pro controller", "8bitdo", "xbox", "wireless controller", "stadia", "nacon"];
    match icon {
        "input-gaming" => return "controller",
        "audio-headset" | "audio-headphones" => return "headset",
        "input-keyboard" => return "keyboard",
        "input-mouse" | "input-tablet" => return "mouse",
        "phone" | "multimedia-player" => return "phone",
        "computer" | "laptop" => return "computer",
        _ => {}
    }
    if pad.iter().any(|k| n.contains(k)) { return "controller" }
    if ["headset", "headphone", "earbud", "airpods", "buds", "wh-1000", "wf-1000", "pulse 3d"].iter().any(|k| n.contains(k)) { return "headset" }
    if ["speaker", "soundbar", "boombox", "jbl", "echo", "homepod"].iter().any(|k| n.contains(k)) { return "speaker" }
    if n.contains("keyboard") { return "keyboard" }
    if n.contains("mouse") || n.contains("trackpad") { return "mouse" }
    if icon == "audio-card" { return "speaker" }
    "other"
}

/// From the Bluetooth class of device: major 1 computer, 2 phone, 4 audio, 5 peripheral
pub fn kind_from_cod(major: u32, minor: u32) -> &'static str {
    match major {
        1 => "computer",
        2 => "phone",
        4 => match minor { 1 | 2 | 6 => "headset", 5..=12 => "speaker", _ => "speaker" },
        5 => {
            // the minor field: the top two bits say keyboard (1) or pointing device (2), the rest the kind
            if minor & 0x10 != 0 { "keyboard" } else if minor & 0x20 != 0 { "mouse" } else if matches!(minor & 0x0f, 1 | 2) { "controller" } else { "other" }
        }
        _ => "other",
    }
}

// ------------------------------------------------------------ text parsing (bluetoothctl)

/// `bluetoothctl devices`: "Device AA:BB:CC:DD:EE:FF Name"
pub fn parse_devices(out: &str) -> Vec<(String, String)> {
    out.lines().filter_map(|l| {
        let r = l.trim().strip_prefix("Device ")?;
        let (mac, name) = r.split_once(' ').unwrap_or((r, ""));
        valid_mac(mac).then(|| (mac.to_string(), name.trim().to_string()))
    }).collect()
}

/// `bluetoothctl info MAC`
pub fn parse_info(mac: &str, fallback_name: &str, out: &str) -> BtDevice {
    let field = |k: &str| out.lines().find_map(|l| l.trim().strip_prefix(k).and_then(|v| v.strip_prefix(':')).map(|v| v.trim().to_string()));
    let yes = |k: &str| field(k).map(|v| v == "yes").unwrap_or(false);
    let name = field("Alias").filter(|v| !v.is_empty()).or_else(|| field("Name")).unwrap_or_else(|| fallback_name.to_string());
    let icon = field("Icon").unwrap_or_default();
    // "RSSI: 0xffffffc4 (-60)" or "RSSI: -60"
    let rssi = field("RSSI").and_then(|v| v.rsplit('(').next().map(|s| s.trim_end_matches(')').to_string())).and_then(|v| v.trim().parse::<i32>().ok());
    BtDevice { id: mac.to_string(), kind: kind_from(&icon, &name).to_string(), name, paired: yes("Paired"), connected: yes("Connected"), rssi }
}

/// `bluetoothctl show`: (an adapter exists, it is on)
pub fn parse_show(out: &str) -> (bool, bool) {
    if out.contains("No default controller") || out.trim().is_empty() { return (false, false) }
    (true, out.lines().any(|l| l.trim() == "Powered: yes"))
}

pub fn valid_mac(s: &str) -> bool {
    s.len() == 17 && s.split(':').count() == 6 && s.split(':').all(|p| p.len() == 2 && p.chars().all(|c| c.is_ascii_hexdigit()))
}

/// paired and connected first, then by signal; unnamed devices (only an address) last
pub fn order(v: &mut Vec<BtDevice>) {
    v.sort_by(|a, b| {
        let unnamed = |d: &BtDevice| d.name.is_empty() || d.name.replace('-', ":") == d.id.replace('-', ":");
        (b.connected, b.paired, !unnamed(b), b.rssi.unwrap_or(-200)).cmp(&(a.connected, a.paired, !unnamed(a), a.rssi.unwrap_or(-200)))
    });
}

// ------------------------------------------------------------ Windows

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{HSTRING, IInspectable, Interface};
    use windows::Devices::Bluetooth::{BluetoothCacheMode, BluetoothDevice};
    use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationKind, DevicePairingKinds, DevicePairingResultStatus, DeviceUnpairingResultStatus};
    use windows::Devices::Radios::{Radio, RadioAccessStatus, RadioKind, RadioState};
    use windows::Foundation::{IPropertyValue, TypedEventHandler};

    const CLASSIC: &str = "{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}";
    const LE: &str = "{bb7bb05e-5972-42b5-94fc-76eaa7084d49}";

    fn radio() -> Option<Radio> {
        let _ = Radio::RequestAccessAsync().and_then(|o| o.join());
        Radio::GetRadiosAsync().ok()?.join().ok()?.into_iter().find(|r| r.Kind().ok() == Some(RadioKind::Bluetooth))
    }

    pub fn power(on: bool) -> Result<(), String> {
        let r = radio().ok_or("No Bluetooth adapter")?;
        let acc = Radio::RequestAccessAsync().and_then(|o| o.join()).map_err(|_| SYSTEM.to_string())?;
        if acc != RadioAccessStatus::Allowed { return Err(SYSTEM.into()) }
        let st = r.SetStateAsync(if on { RadioState::On } else { RadioState::Off }).and_then(|o| o.join()).map_err(|_| SYSTEM.to_string())?;
        if st == RadioAccessStatus::Allowed { Ok(()) } else { Err(SYSTEM.into()) }
    }

    fn prop(info: &DeviceInformation, key: &str) -> Option<IPropertyValue> {
        let v: IInspectable = info.Properties().ok()?.Lookup(&HSTRING::from(key)).ok()?;
        v.cast::<IPropertyValue>().ok()
    }
    fn prop_bool(i: &DeviceInformation, k: &str) -> bool { prop(i, k).and_then(|p| p.GetBoolean().ok()).unwrap_or(false) }
    fn prop_u32(i: &DeviceInformation, k: &str) -> Option<u32> { prop(i, k).and_then(|p| p.GetUInt32().ok()) }

    /// `paired_only`: just what the system already knows (answers at once). Otherwise the system also looks for nearby
    /// devices, which takes many seconds.
    fn find(paired_only: bool) -> Vec<BtDevice> {
        let mut aqs = format!("(System.Devices.Aep.ProtocolId:=\"{CLASSIC}\" OR System.Devices.Aep.ProtocolId:=\"{LE}\")");
        if paired_only { aqs.push_str(" AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#True") }
        let props: Vec<HSTRING> = ["System.Devices.Aep.IsPaired", "System.Devices.Aep.IsConnected", "System.Devices.Aep.DeviceAddress", "System.Devices.Aep.SignalStrength", "System.Devices.Aep.Bluetooth.Cod.Major", "System.Devices.Aep.Bluetooth.Cod.Minor"].iter().map(|s| HSTRING::from(*s)).collect();
        let iter = windows_collections::IIterable::<HSTRING>::from(props);
        let Ok(op) = DeviceInformation::FindAllAsyncWithKindAqsFilterAndAdditionalProperties(&HSTRING::from(aqs), &iter, DeviceInformationKind::AssociationEndpoint) else { return vec![] };
        let Ok(all) = op.join() else { return vec![] };
        let mut v: Vec<(String, BtDevice)> = Vec::new();
        for i in all {
            let name = i.Name().map(|n| n.to_string()).unwrap_or_default();
            let paired = prop_bool(&i, "System.Devices.Aep.IsPaired") || i.Pairing().and_then(|p| p.IsPaired()).unwrap_or(false);
            // nearby devices without a name are mostly beacons: not worth listing
            if name.is_empty() && !paired { continue }
            let addr = prop(&i, "System.Devices.Aep.DeviceAddress").and_then(|p| p.GetString().ok()).map(|s| s.to_string().to_lowercase().replace('-', ":")).unwrap_or_default();
            let cod = prop_u32(&i, "System.Devices.Aep.Bluetooth.Cod.Major").map(|m| kind_from_cod(m, prop_u32(&i, "System.Devices.Aep.Bluetooth.Cod.Minor").unwrap_or(0)));
            let by_name = kind_from("", &name);
            let kind = if by_name != "other" { by_name } else { cod.unwrap_or("other") };
            let d = BtDevice {
                id: i.Id().map(|s| s.to_string()).unwrap_or_default(),
                name, kind: kind.to_string(), paired,
                connected: prop_bool(&i, "System.Devices.Aep.IsConnected"),
                rssi: prop(&i, "System.Devices.Aep.SignalStrength").and_then(|p| p.GetInt32().ok()),
            };
            // the same device shows up for classic and low energy: one entry, the more useful one
            let key = if addr.is_empty() { d.id.clone() } else { addr };
            match v.iter_mut().find(|(k, _)| *k == key) {
                Some((_, o)) => { if (d.paired, d.connected) > (o.paired, o.connected) { *o = d } }
                None => v.push((key, d)),
            }
        }
        v.into_iter().map(|(_, d)| d).collect()
    }

    /// scan_secs 0: the paired devices at once. More: the paired ones and the ones nearby (the interface asks in the background).
    pub fn info(scan_secs: u32) -> BtInfo {
        let mut i = BtInfo::default();
        match radio() {
            Some(r) => { i.present = true; i.on = r.State().ok() == Some(RadioState::On) }
            None => return i,
        }
        if i.on { i.devices = find(scan_secs == 0); order(&mut i.devices) }
        i
    }

    fn device(id: &str) -> Result<DeviceInformation, String> {
        DeviceInformation::CreateFromIdAsync(&HSTRING::from(id)).and_then(|o| o.join()).map_err(|_| "That device is not there any more".to_string())
    }

    pub fn pair(id: &str) -> Result<(), String> {
        let d = device(id)?;
        let p = d.Pairing().map_err(|_| SYSTEM.to_string())?;
        if p.IsPaired().unwrap_or(false) { return Ok(()) }
        if !p.CanPair().unwrap_or(false) { return Err(SYSTEM.into()) }
        let cp = p.Custom().map_err(|_| SYSTEM.to_string())?;
        // Just-works devices (controllers, speakers) are confirmed; old headsets ask for the PIN 0000.
        // Anything that needs a number typed or compared goes to the system's own window.
        let h = TypedEventHandler::new(|_, args: windows::core::Ref<'_, windows::Devices::Enumeration::DevicePairingRequestedEventArgs>| {
            if let Some(a) = args.as_ref() {
                match a.PairingKind()? {
                    DevicePairingKinds::ProvidePin => a.AcceptWithPin(&HSTRING::from("0000"))?,
                    DevicePairingKinds::ConfirmOnly => a.Accept()?,
                    _ => {}
                }
            }
            Ok(())
        });
        let token = cp.PairingRequested(&h).map_err(|_| SYSTEM.to_string())?;
        let r = cp.PairAsync(DevicePairingKinds::ConfirmOnly | DevicePairingKinds::ProvidePin).and_then(|o| o.join());
        let _ = cp.RemovePairingRequested(token);
        match r.and_then(|r| r.Status()) {
            Ok(DevicePairingResultStatus::Paired) | Ok(DevicePairingResultStatus::AlreadyPaired) => Ok(()),
            Ok(DevicePairingResultStatus::AuthenticationFailure) | Ok(DevicePairingResultStatus::RequiredHandlerNotRegistered) | Ok(DevicePairingResultStatus::PairingCanceled) => Err(SYSTEM.into()),
            Ok(DevicePairingResultStatus::Failed) | Ok(DevicePairingResultStatus::ConnectionRejected) | Ok(DevicePairingResultStatus::NotReadyToPair) | Ok(DevicePairingResultStatus::NotPaired) => Err("Pairing did not work. Put the device in pairing mode and try again.".into()),
            _ => Err(SYSTEM.into()),
        }
    }

    pub fn connect(id: &str) -> Result<(), String> {
        // opening the device and asking for its services makes the system connect to it
        let dev = BluetoothDevice::FromIdAsync(&HSTRING::from(id)).and_then(|o| o.join()).map_err(|_| SYSTEM.to_string())?;
        if dev.ConnectionStatus().ok() == Some(windows::Devices::Bluetooth::BluetoothConnectionStatus::Connected) { return Ok(()) }
        let _ = dev.GetRfcommServicesWithCacheModeAsync(BluetoothCacheMode::Uncached).and_then(|o| o.join());
        std::thread::sleep(std::time::Duration::from_millis(1500));
        if dev.ConnectionStatus().ok() == Some(windows::Devices::Bluetooth::BluetoothConnectionStatus::Connected) { Ok(()) } else { Err(SYSTEM.into()) }
    }

    /// Windows has no call for this: its own Bluetooth page does it.
    pub fn disconnect(_id: &str) -> Result<(), String> { Err(SYSTEM.into()) }

    pub fn forget(id: &str) -> Result<(), String> {
        let d = device(id)?;
        let r = d.Pairing().and_then(|p| p.UnpairAsync()).and_then(|o| o.join()).and_then(|r| r.Status()).map_err(|_| SYSTEM.to_string())?;
        match r { DeviceUnpairingResultStatus::Unpaired | DeviceUnpairingResultStatus::AlreadyUnpaired => Ok(()), _ => Err(SYSTEM.into()) }
    }
}

// ------------------------------------------------------------ Linux

#[cfg(not(windows))]
mod imp {
    use super::*;

    fn ctl(args: &[&str]) -> Option<String> {
        let o = obsydyn_core::host::command("bluetoothctl").args(args).output().ok()?;
        // bluetoothctl exits 0 even for many failures: the text says what happened
        let s = String::from_utf8_lossy(&o.stdout).into_owned();
        (o.status.success() && !s.contains("Failed to") && !s.contains("not available")).then_some(s)
    }

    pub fn power(on: bool) -> Result<(), String> {
        ctl(&["power", if on { "on" } else { "off" }]).map(|_| ()).ok_or_else(|| SYSTEM.to_string())
    }

    /// scan_secs > 0: look for nearby devices that long first
    pub fn info(scan_secs: u32) -> BtInfo {
        let mut i = BtInfo::default();
        let Some(show) = ctl(&["show"]) else { return i };
        let (present, on) = parse_show(&show);
        i.present = present;
        i.on = on;
        if !on { return i }
        if scan_secs > 0 { let _ = obsydyn_core::host::command("bluetoothctl").args(["--timeout", &scan_secs.min(30).to_string(), "scan", "on"]).output(); }
        let list = ctl(&["devices"]).map(|s| parse_devices(&s)).unwrap_or_default();
        i.devices = list.iter().take(40).map(|(mac, name)| parse_info(mac, name, &ctl(&["info", mac]).unwrap_or_default())).collect();
        order(&mut i.devices);
        i
    }

    fn mac(id: &str) -> Result<&str, String> { if valid_mac(id) { Ok(id) } else { Err(SYSTEM.into()) } }

    pub fn pair(id: &str) -> Result<(), String> {
        let m = mac(id)?;
        // no input and no display: devices that confirm by themselves (controllers, speakers, headsets) pair at once
        let o = obsydyn_core::host::command("bluetoothctl").args(["--agent", "NoInputNoOutput", "--timeout", "30", "pair", m]).output().map_err(|_| SYSTEM.to_string())?;
        let s = String::from_utf8_lossy(&o.stdout).into_owned();
        if !(s.contains("Pairing successful") || s.contains("AlreadyExists")) { return Err("Pairing did not work. Put the device in pairing mode and try again.".into()) }
        let _ = ctl(&["trust", m]);
        let _ = ctl(&["connect", m]);
        Ok(())
    }

    pub fn connect(id: &str) -> Result<(), String> {
        let m = mac(id)?;
        let _ = ctl(&["trust", m]);
        ctl(&["--timeout", "15", "connect", m]).filter(|s| s.contains("Connection successful")).map(|_| ()).ok_or_else(|| "Could not connect. Is the device on and nearby?".to_string())
    }

    pub fn disconnect(id: &str) -> Result<(), String> { ctl(&["disconnect", mac(id)?]).map(|_| ()).ok_or_else(|| SYSTEM.to_string()) }
    pub fn forget(id: &str) -> Result<(), String> { ctl(&["remove", mac(id)?]).map(|_| ()).ok_or_else(|| SYSTEM.to_string()) }
}

/// `scan_secs`: look for nearby devices that long first (0: only what the system already knows)
pub fn info(scan_secs: u32) -> BtInfo { imp::info(scan_secs) }
pub fn power(on: bool) -> Result<(), String> { imp::power(on) }
pub fn pair(id: &str) -> Result<(), String> { imp::pair(id) }
pub fn connect(id: &str) -> Result<(), String> { imp::connect(id) }
pub fn disconnect(id: &str) -> Result<(), String> { imp::disconnect(id) }
pub fn forget(id: &str) -> Result<(), String> { imp::forget(id) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_list_lines() {
        let l = parse_devices("Device 40:8D:5C:AA:BB:CC DualSense Wireless Controller\nDevice 00:11:22:33:44:55 \nNoise\nDevice nope Bad\n");
        assert_eq!(l, vec![("40:8D:5C:AA:BB:CC".to_string(), "DualSense Wireless Controller".to_string()), ("00:11:22:33:44:55".to_string(), String::new())]);
    }

    #[test]
    fn info_reads_state_icon_and_signal() {
        let out = "Device 40:8D:5C:AA:BB:CC (public)\n\tName: Wireless Controller\n\tAlias: My Pad\n\tClass: 0x00002508\n\tIcon: input-gaming\n\tPaired: yes\n\tTrusted: yes\n\tConnected: no\n\tRSSI: 0xffffffc4 (-60)\n";
        let d = parse_info("40:8D:5C:AA:BB:CC", "x", out);
        assert_eq!((d.name.as_str(), d.kind.as_str(), d.paired, d.connected, d.rssi), ("My Pad", "controller", true, false, Some(-60)));
        let d = parse_info("00:11:22:33:44:55", "Speaker X", "Device 00:11:22:33:44:55 (public)\n\tPaired: no\n\tConnected: yes\n\tRSSI: -42\n");
        assert_eq!((d.name.as_str(), d.kind.as_str(), d.paired, d.connected, d.rssi), ("Speaker X", "speaker", false, true, Some(-42)));
    }

    #[test]
    fn adapter_state() {
        assert_eq!(parse_show("Controller 00:1A:7D:DA:71:13 (public)\n\tPowered: yes\n"), (true, true));
        assert_eq!(parse_show("Controller 00:1A:7D:DA:71:13 (public)\n\tPowered: no\n"), (true, false));
        assert_eq!(parse_show("No default controller available\n"), (false, false));
    }

    #[test]
    fn types_from_icons_names_and_classes() {
        assert_eq!(kind_from("audio-headset", "x"), "headset");
        assert_eq!(kind_from("", "DualSense Wireless Controller"), "controller");
        assert_eq!(kind_from("", "Xbox Wireless Controller"), "controller");
        assert_eq!(kind_from("", "Sony WH-1000XM5"), "headset");
        assert_eq!(kind_from("", "Logitech MX Keys Keyboard"), "keyboard");
        assert_eq!(kind_from("", "Thing"), "other");
        assert_eq!(kind_from_cod(5, 0x02), "controller");
        assert_eq!(kind_from_cod(5, 0x10), "keyboard");
        assert_eq!(kind_from_cod(5, 0x20), "mouse");
        assert_eq!(kind_from_cod(4, 1), "headset");
        assert_eq!(kind_from_cod(2, 3), "phone");
    }

    #[test]
    fn addresses_are_checked_before_they_reach_a_program() {
        assert!(valid_mac("40:8D:5C:AA:BB:cc"));
        assert!(!valid_mac("40:8D:5C:AA:BB"));
        assert!(!valid_mac("--help"));
        assert!(!valid_mac("40:8D:5C:AA:BB:ZZ"));
    }

    #[test]
    fn connected_and_paired_come_first() {
        let d = |n: &str, p, c, r| BtDevice { id: n.into(), name: n.into(), kind: "other".into(), paired: p, connected: c, rssi: r };
        let mut v = vec![d("far", false, false, Some(-90)), d("near", false, false, Some(-40)), d("saved", true, false, None), d("on", true, true, None)];
        order(&mut v);
        assert_eq!(v.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), vec!["on", "saved", "near", "far"]);
    }
}
