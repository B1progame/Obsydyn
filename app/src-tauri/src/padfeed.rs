//! The bridge's own view of every PlayStation pad: read only, one handle each, so two players get two
//! virtual pads and the short Bluetooth report stays as it is (nothing is ever written).

#[cfg(windows)]
pub struct Pad { dev: Option<hidapi::HidDevice>, path: std::ffi::CString, ds5: bool, bt: bool, tried: std::time::Instant }

/// The report as the translated pad shows it: the touchpad's click is the View button.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn state_of(i: &crate::padin::Input) -> crate::remap::XState {
    let mut s = i.xstate();
    if i.b2 & 0x02 != 0 { s.buttons |= 0x0020 }
    s
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_touchpad_click_is_a_button() {
        let mut r = [0u8; 78];
        r[..8].copy_from_slice(&[0x01, 128, 128, 128, 128, 0x08, 0, 0x02]);
        assert_eq!(super::state_of(&crate::padin::parse(true, &r).unwrap()).buttons, 0x0020);
    }
}

#[cfg(windows)]
const DS4: [u16; 3] = [0x05c4, 0x09cc, 0x0ba0];
#[cfg(windows)]
const DS5: [u16; 2] = [0x0ce6, 0x0df2];

#[cfg(windows)]
fn sony(d: &hidapi::DeviceInfo) -> bool { d.vendor_id() == 0x054c && d.usage_page() == 1 && d.usage() == 5 && (DS5.contains(&d.product_id()) || DS4.contains(&d.product_id())) }

/// A PlayStation pad is there that none of these is.
#[cfg(windows)]
pub fn newcomer(pads: &[Pad]) -> bool {
    hidapi::HidApi::new().is_ok_and(|a| a.device_list().any(|d| sony(d) && !pads.iter().any(|p| p.path.as_c_str() == d.path())))
}

/// The pads there are now (at most four), in the system's order: the first is the one rumble goes to.
#[cfg(windows)]
pub fn open() -> Vec<Pad> {
    let Ok(api) = hidapi::HidApi::new() else { return vec![] };
    let mut out: Vec<Pad> = Vec::new();
    for d in api.device_list().filter(|d| sony(d)) {
        let ds5 = DS5.contains(&d.product_id());
        if out.len() == 4 { continue }
        let bt = matches!(d.bus_type(), hidapi::BusType::Bluetooth);
        let path = d.path().to_owned();
        if let Ok(dev) = api.open_path(&path) { let _ = dev.set_blocking_mode(false); out.push(Pad { dev: Some(dev), path, ds5, bt, tried: std::time::Instant::now() }) }
    }
    out
}

#[cfg(windows)]
impl Pad {
    pub fn same(&self, other: &Pad) -> bool { self.path == other.path }

    /// On a cable only.
    pub fn rumble(&self, strong: u8, weak: u8) {
        let kind = if self.ds5 { crate::pad::Kind::Ds5 } else { crate::pad::Kind::Ds4 };
        if let (false, Some(d)) = (self.bt, &self.dev) { let _ = d.write(&crate::pad::rumble_report(kind, false, 0, crate::pad::scale_rumble(strong), crate::pad::scale_rumble(weak))); }
    }

    /// The newest state, when a new report came. A pad that went away is looked for again under the
    /// same path (the hidden one): no other pad ever takes its place.
    pub fn read(&mut self) -> Option<crate::remap::XState> {
        let Some(dev) = &self.dev else {
            if self.tried.elapsed() < std::time::Duration::from_secs(1) { return None }
            self.tried = std::time::Instant::now();
            self.dev = hidapi::HidApi::new().ok().and_then(|a| a.open_path(&self.path).ok()).inspect(|d| { let _ = d.set_blocking_mode(false); });
            return None;
        };
        let mut buf = [0u8; 128];
        let mut last = None;
        for _ in 0..32 {
            match dev.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => { if let Some(i) = crate::padin::parse(self.ds5, &buf[..n]) { last = Some(state_of(&i)) } }
                // gone: the virtual pad is left at rest
                Err(_) => { self.dev = None; return Some(Default::default()) }
            }
        }
        last
    }
}
