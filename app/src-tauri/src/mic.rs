//! The PC's microphone mute, for the DualSense mute button.
//! Windows: the default capture device's mute through the audio endpoint. Elsewhere: `pactl` (PipeWire
//! and PulseAudio both answer it).

#[cfg(windows)]
fn endpoint() -> windows::core::Result<windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume> {
    use windows::Win32::Media::Audio::{eCapture, eConsole, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let dev = en.GetDefaultAudioEndpoint(eCapture, eConsole)?;
        dev.Activate(CLSCTX_ALL, None)
    }
}

/// Whether the microphone is muted now; none when there is no microphone to ask.
pub fn muted() -> Option<bool> {
    #[cfg(windows)]
    { endpoint().ok().and_then(|ep| unsafe { ep.GetMute().ok() }).map(|b| b.as_bool()) }
    #[cfg(not(windows))]
    {
        let o = obsydyn_core::host::command("pactl").args(["get-source-mute", "@DEFAULT_SOURCE@"]).output().ok()?;
        o.status.success().then(|| parse_pactl(&String::from_utf8_lossy(&o.stdout)))?
    }
}

#[cfg_attr(windows, allow(dead_code))]
fn parse_pactl(text: &str) -> Option<bool> {
    let v = text.lines().find_map(|l| l.trim().strip_prefix("Mute:"))?.trim();
    match v { "yes" => Some(true), "no" => Some(false), _ => None }
}

/// Mutes or unmutes the microphone. Returns the state it is in now.
pub fn set_muted(on: bool) -> Option<bool> {
    #[cfg(windows)]
    {
        let ep = endpoint().ok()?;
        unsafe { ep.SetMute(on, std::ptr::null()).ok()? };
        Some(on)
    }
    #[cfg(not(windows))]
    {
        let ok = obsydyn_core::host::command("pactl").args(["set-source-mute", "@DEFAULT_SOURCE@", if on { "1" } else { "0" }]).status().ok()?.success();
        ok.then_some(on)
    }
}

/// Flips the microphone. Returns the new state, or none when there is no microphone.
pub fn toggle() -> Option<bool> { set_muted(!muted()?) }

#[cfg(test)]
mod tests {
    #[test]
    fn reads_pactls_answer() {
        assert_eq!(super::parse_pactl("Mute: yes\n"), Some(true));
        assert_eq!(super::parse_pactl("Mute: no"), Some(false));
        assert_eq!(super::parse_pactl("garbage"), None);
    }
}
