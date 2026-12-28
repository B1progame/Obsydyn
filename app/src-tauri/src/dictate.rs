//! Speech typing: the person talks, the words appear in the field. Whisper (whisper.cpp's own command line
//! program) turns speech into text on this PC; nothing is sent anywhere.
//! The sound is held in memory, written once to a private WAV file for the program and deleted right after, also
//! on errors. What was said is never logged.
//! Engine and model are fetched only after the person said yes, through toolsetup.rs (same folder, progress and
//! checks as the other tools). Every file is pinned to a version and a SHA-256.
//! Recording: Windows through Core Audio (WASAPI), Linux through `parec` or `arecord` on the host.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};

// ---------------------------------------------------------------- what is downloaded

/// whisper.cpp 1.9.5: the files are on its build tag b5454 (the same commit as tag v1.9.5).
pub const VERSION: &str = "1.9.5";
const ENGINE_BASE: &str = "https://github.com/ggml-org/whisper.cpp/releases/download/b5454/";
const MODEL_BASE: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/";

#[derive(Clone, Copy, Debug)]
pub struct File { pub name: &'static str, pub size: u64, pub sha256: &'static str }

impl File {
    pub fn url(&self) -> String { format!("{}{}", if self.name.ends_with(".bin") { MODEL_BASE } else { ENGINE_BASE }, self.name) }
}

/// Multilingual models, quantised. `base` is the small download, `small` understands noticeably more.
pub const BASE: File = File { name: "ggml-base-q5_1.bin", size: 59_707_625, sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898" };
pub const SMALL: File = File { name: "ggml-small-q5_1.bin", size: 190_085_487, sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb" };

/// The official program for this system, if whisper.cpp publishes one.
pub fn engine_file() -> Option<File> {
    if cfg!(all(windows, target_pointer_width = "64")) {
        Some(File { name: "whisper-bin-x64.zip", size: 8_928_640, sha256: "6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb" })
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        Some(File { name: "whisper-bin-ubuntu-x64.tar.gz", size: 10_364_195, sha256: "a72becf15d7917f990f6313867a52638b82b7f9ef237fb0c980dac56a135781c" })
    } else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
        Some(File { name: "whisper-bin-ubuntu-arm64.tar.gz", size: 4_608_377, sha256: "6b95ebfc60447df48e70ef00a73bdc3f41679ed2d01ef465827206a2ff325149" })
    } else { None }
}

// ---------------------------------------------------------------- where it lives

/// `tools/whisper`: `engine/`, `models/` and `tmp/` (the WAV of one sentence).
pub fn dir() -> Option<PathBuf> { Some(crate::toolsetup::tools_root()?.join("whisper")) }
pub fn cli_name() -> &'static str { if cfg!(windows) { "whisper-cli.exe" } else { "whisper-cli" } }
pub fn engine_there() -> bool { dir().is_some_and(|d| d.join("engine").join(cli_name()).is_file()) }
pub fn model_there(m: &File) -> bool { dir().is_some_and(|d| d.join("models").join(m.name).metadata().is_ok_and(|x| x.len() == m.size)) }
/// The model to use: the better one when it was fetched.
fn model() -> Option<File> { [SMALL, BASE].into_iter().find(model_there) }
pub fn ready_here() -> bool { engine_there() && model().is_some() }

pub fn ready(_app: &tauri::AppHandle) -> bool { ready_here() }

// ---------------------------------------------------------------- the sound (pure)

pub const RATE: usize = 16_000;
/// 30 ms
const FRAME: usize = RATE * 30 / 1000;
const SILENCE_MS: u32 = 1_200;
const NOBODY_MS: u32 = 6_000;
pub const LONGEST_MS: u32 = 20_000;

#[derive(PartialEq, Debug, Clone, Copy)]
pub enum Heard { Going, Done, Nobody }

/// Finds the end of a sentence by loudness. The floor follows the room's noise, so a fan is not speech.
#[derive(Default)]
pub struct Endpoint { ms: u32, floor: f32, run: u32, quiet: u32, pub spoke: bool }

impl Endpoint {
    pub fn push(&mut self, rms: f32) -> Heard {
        self.ms += 30;
        // down at once, up very slowly
        self.floor = if self.ms == 30 { rms } else { rms.min(self.floor * 1.004 + 0.000_02) };
        let loud = rms > (self.floor * 3.0).clamp(0.008, 0.05);
        if loud { self.run += 1; self.quiet = 0 } else { self.run = 0; self.quiet += 30 }
        // 90 ms in a row: a click or a key is shorter than that
        if self.run >= 3 { self.spoke = true }
        if self.spoke && (self.quiet >= SILENCE_MS || self.ms >= LONGEST_MS) { Heard::Done }
        else if !self.spoke && self.ms >= NOBODY_MS { Heard::Nobody }
        else { Heard::Going }
    }
}

pub fn rms(s: &[i16]) -> f32 {
    if s.is_empty() { return 0.0 }
    (s.iter().map(|&x| (x as f32 / 32768.0).powi(2)).sum::<f32>() / s.len() as f32).sqrt()
}

/// One recording as it comes in.
#[derive(Default)]
pub struct Take { pub samples: Vec<i16>, seen: usize, pub ep: Endpoint }

impl Take {
    pub fn push(&mut self, chunk: &[i16]) -> Heard {
        self.samples.extend_from_slice(chunk);
        while self.samples.len() - self.seen >= FRAME {
            let v = rms(&self.samples[self.seen..self.seen + FRAME]);
            self.seen += FRAME;
            set_level(v);
            let h = self.ep.push(v);
            if h != Heard::Going { return h }
        }
        Heard::Going
    }
}

/// A 16 kHz mono 16-bit WAV, padded to a little over a second (whisper refuses very short sound).
pub fn wav(samples: &[i16]) -> Vec<u8> {
    let n = samples.len().max(RATE * 11 / 10);
    let data = (n * 2) as u32;
    let mut v = Vec::with_capacity(44 + n * 2);
    v.extend_from_slice(b"RIFF");
    v.extend((36 + data).to_le_bytes());
    v.extend_from_slice(b"WAVEfmt ");
    for x in [16u32, 0x0001_0001, RATE as u32, RATE as u32 * 2, 0x0010_0002] { v.extend(x.to_le_bytes()) }
    v.extend_from_slice(b"data");
    v.extend(data.to_le_bytes());
    for s in samples { v.extend(s.to_le_bytes()) }
    v.resize(44 + n * 2, 0);
    v
}

/// The app's language as whisper names it.
pub fn whisper_lang(lang: &str) -> &'static str {
    let short = lang.split(['-', '_']).next().unwrap_or("");
    ["en", "de", "es", "fr", "it", "nl", "pl", "pt", "tr"].into_iter().find(|l| *l == short).unwrap_or("auto")
}

/// What whisper printed, as typed text: one line, without its notes such as [BLANK_AUDIO] or (music).
pub fn clean(out: &str) -> String {
    let mut s = String::new();
    let mut deep = 0usize;
    for c in out.chars() {
        match c {
            '[' | '(' => deep += 1,
            ']' | ')' if deep > 0 => deep -= 1,
            '♪' | '*' => {}
            _ if deep == 0 => s.push(if c.is_control() { ' ' } else { c }),
            _ => {}
        }
    }
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().any(char::is_alphanumeric) { s } else { String::new() }
}

// ---------------------------------------------------------------- running whisper

/// A program of the host. Inside the Flatpak it ends together with the `flatpak-spawn` that started it.
fn host(program: &Path, cwd: Option<&Path>) -> Command {
    #[allow(unused_mut)]
    let mut c = if obsydyn_core::host::in_flatpak() {
        let mut c = Command::new("flatpak-spawn");
        c.args(["--host", "--watch-bus"]);
        if let Some(d) = cwd { c.arg(format!("--directory={}", d.display())); }
        c.arg(program);
        c
    } else {
        let mut c = Command::new(program);
        if let Some(d) = cwd { c.current_dir(d); }
        c
    };
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    c
}

/// Whether the fetched program starts at all on this system (a missing runtime library shows here).
pub fn engine_starts(engine: &Path) -> bool {
    host(&engine.join(cli_name()), Some(engine)).arg("--help").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success())
}

/// `wav` and `model` are names relative to `root`, so a user folder with any letters in it works.
pub fn transcribe(root: &Path, model: &str, wav: &str, lang: &str, cancel: &AtomicBool) -> Result<String, String> {
    const FAIL: &str = "The speech could not be turned into text.";
    let threads = std::thread::available_parallelism().map_or(2, |n| n.get().min(4)).to_string();
    let mut child = host(&root.join("engine").join(cli_name()), Some(root))
        .args(["-m", model, "-f", wav, "-l", whisper_lang(lang), "-t", &threads, "-nt", "-np", "-sns"])
        .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null())
        .spawn().map_err(|_| FAIL.to_string())?;
    let mut out = child.stdout.take().ok_or(FAIL)?;
    let reader = std::thread::spawn(move || { let mut s = Vec::new(); let _ = std::io::Read::read_to_end(&mut out, &mut s); s });
    let t0 = Instant::now();
    let status = loop {
        if let Ok(Some(s)) = child.try_wait() { break Some(s) }
        if cancel.load(Ordering::SeqCst) || t0.elapsed() > Duration::from_secs(90) { let _ = child.kill(); let _ = child.wait(); break None }
        std::thread::sleep(Duration::from_millis(30));
    };
    let text = reader.join().unwrap_or_default();
    if cancel.load(Ordering::SeqCst) { return Ok(String::new()) }
    if !status.is_some_and(|s| s.success()) { return Err(FAIL.into()) }
    Ok(clean(&String::from_utf8_lossy(&text)))
}

/// The WAV of one sentence; gone when this is dropped, whatever happened.
struct Temp(PathBuf);
impl Drop for Temp { fn drop(&mut self) { let _ = std::fs::remove_file(&self.0); } }

/// Writes the samples into a private file under `root/tmp`, runs whisper on it and removes it.
pub fn say_to_text(root: &Path, model: &str, samples: &[i16], lang: &str, cancel: &AtomicBool) -> Result<String, String> {
    const FAIL: &str = "The speech could not be turned into text.";
    let tmp = root.join("tmp");
    crate::update::private_dir(&tmp)?;
    // left over from a crash
    for e in std::fs::read_dir(&tmp).into_iter().flatten().flatten() { let _ = std::fs::remove_file(e.path()); }
    let mut r = [0u8; 8];
    getrandom::getrandom(&mut r).map_err(|_| FAIL.to_string())?;
    let name = format!("say-{}.wav", crate::hapcore::hex(&r));
    let file = Temp(tmp.join(&name));
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    { use std::os::unix::fs::OpenOptionsExt; o.mode(0o600); }
    o.open(&file.0).and_then(|mut f| std::io::Write::write_all(&mut f, &wav(samples))).map_err(|_| FAIL.to_string())?;
    transcribe(root, model, &format!("tmp/{name}"), lang, cancel)
}

// ---------------------------------------------------------------- one listening at a time

static BUSY: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
static STOP: AtomicBool = AtomicBool::new(false);
static WRITING: AtomicBool = AtomicBool::new(false);
static LEVEL: AtomicU32 = AtomicU32::new(0);

fn set_level(rms: f32) { LEVEL.store((rms * 6.0).min(1.0).to_bits(), Ordering::Relaxed) }
/// 0..1, how loud the microphone is while listening
pub fn level() -> f32 { f32::from_bits(LEVEL.load(Ordering::Relaxed)) }
/// Throws away what is being heard or written.
pub fn cancel() { CANCEL.store(true, Ordering::SeqCst) }
/// Stops listening now and uses what was said.
pub fn stop() { STOP.store(true, Ordering::SeqCst) }
fn ending() -> bool { CANCEL.load(Ordering::SeqCst) || STOP.load(Ordering::SeqCst) }

struct Busy;
impl Drop for Busy { fn drop(&mut self) { set_level(0.0); WRITING.store(false, Ordering::SeqCst); BUSY.store(false, Ordering::SeqCst) } }

/// Records from the default microphone until the person stops talking, then returns the text. Empty when
/// nothing was said or it was cancelled. Blocks; call it off the main thread.
pub fn listen(_app: &tauri::AppHandle, lang: &str) -> Result<String, String> { listen_here(lang) }

pub fn listen_here(lang: &str) -> Result<String, String> {
    if BUSY.swap(true, Ordering::SeqCst) { return Err("Already listening".into()) }
    let _busy = Busy;
    CANCEL.store(false, Ordering::SeqCst);
    STOP.store(false, Ordering::SeqCst);
    let (Some(root), Some(m), true) = (dir(), model(), engine_there()) else { return Err("Speech typing is not set up yet.".into()) };
    if crate::mic::muted() == Some(true) { return Err("The microphone is muted.".into()) }
    let mut take = Take::default();
    record(&mut take)?;
    set_level(0.0);
    if CANCEL.load(Ordering::SeqCst) { return Ok(String::new()) }
    if !take.ep.spoke { return if dead(&take.samples) { Err("No sound comes from the microphone. Check which one is set as the default.".into()) } else { Ok(String::new()) } }
    WRITING.store(true, Ordering::SeqCst);
    say_to_text(&root, &format!("models/{}", m.name), &take.samples, lang, &CANCEL)
}

// ---------------------------------------------------------------- recording

/// Not even the noise of a quiet room: a virtual or unplugged microphone. (A real one is never this silent.)
fn dead(samples: &[i16]) -> bool { samples.len() > RATE as usize && samples.iter().all(|s| s.unsigned_abs() <= 3) }

#[cfg(windows)]
mod rec {
    use super::*;
    use windows::Win32::Media::Audio::*;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    const NO_MIC: &str = "No microphone found.";

    fn device() -> windows::core::Result<IMMDevice> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            en.GetDefaultAudioEndpoint(eCapture, eConsole)
        }
    }

    pub fn mic_there() -> bool { device().is_ok() }

    fn fail(e: windows::core::Error) -> String {
        if e.code().0 as u32 == 0x8007_0005 { "Windows is not letting apps use the microphone. Turn it on in Settings, Privacy and security, Microphone.".into() } else { "The microphone could not be opened.".into() }
    }

    pub fn record(take: &mut Take) -> Result<(), String> {
        let dev = device().map_err(|_| NO_MIC.to_string())?;
        unsafe {
            let client: IAudioClient = dev.Activate(CLSCTX_ALL, None).map_err(fail)?;
            // Windows converts whatever the device records to what whisper reads: 16 kHz, mono, 16 bit
            let fmt = WAVEFORMATEX { wFormatTag: 1, nChannels: 1, nSamplesPerSec: RATE as u32, nAvgBytesPerSec: RATE as u32 * 2, nBlockAlign: 2, wBitsPerSample: 16, cbSize: 0 };
            client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 10_000_000, 0, &fmt, None).map_err(fail)?;
            let cap: IAudioCaptureClient = client.GetService().map_err(fail)?;
            client.Start().map_err(fail)?;
            let t0 = Instant::now();
            // the clock also ends it when the device delivers nothing
            while !ending() && t0.elapsed() < Duration::from_millis(LONGEST_MS as u64 + 500) {
                std::thread::sleep(Duration::from_millis(20));
                while cap.GetNextPacketSize().map_err(fail)? > 0 {
                    let (mut data, mut frames, mut flags) = (std::ptr::null_mut::<u8>(), 0u32, 0u32);
                    cap.GetBuffer(&mut data, &mut frames, &mut flags, None, None).map_err(fail)?;
                    let chunk: Vec<i16> = if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || data.is_null() { vec![0; frames as usize] }
                        else { std::slice::from_raw_parts(data, frames as usize * 2).chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect() };
                    cap.ReleaseBuffer(frames).map_err(fail)?;
                    if take.push(&chunk) != Heard::Going { let _ = client.Stop(); return Ok(()) }
                }
                if take.samples.is_empty() && t0.elapsed() > Duration::from_millis(NOBODY_MS as u64) { break }
            }
            let _ = client.Stop();
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod rec {
    use super::*;

    /// The recorders looked for, with what makes them write raw 16 kHz mono 16 bit to their output.
    const RECORDERS: [(&str, &[&str]); 2] = [
        ("parec", &["--raw", "--format=s16le", "--rate=16000", "--channels=1", "--latency-msec=30"]),
        ("arecord", &["-q", "-t", "raw", "-f", "S16_LE", "-r", "16000", "-c", "1"]),
    ];

    fn recorder() -> Option<(PathBuf, &'static [&'static str])> { RECORDERS.iter().find_map(|(n, a)| Some((crate::proton::on_path(n)?, *a))) }

    /// A source that only repeats what the speakers play ("monitor") is no microphone.
    pub fn mic_there() -> bool {
        if recorder().is_none() { return false }
        match obsydyn_core::host::command("pactl").arg("get-default-source").output() {
            Ok(o) if o.status.success() => { let s = String::from_utf8_lossy(&o.stdout); let s = s.trim(); !s.is_empty() && !s.ends_with(".monitor") && s != "@DEFAULT_SOURCE@" }
            // no pactl to ask: the recorder says so itself when there is nothing to record from
            _ => true,
        }
    }

    pub fn record(take: &mut Take) -> Result<(), String> {
        use std::io::Read;
        if !mic_there() { return Err("No microphone found.".into()) }
        let (program, args) = recorder().ok_or("No microphone found.")?;
        let mut child = host(&program, None).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_| "The microphone could not be opened.")?;
        let mut out = child.stdout.take().ok_or("The microphone could not be opened.")?;
        let (tx, rx) = std::sync::mpsc::channel::<Vec<u8>>();
        std::thread::spawn(move || {
            let mut b = [0u8; 960];
            while let Ok(n) = out.read(&mut b) { if n == 0 || tx.send(b[..n].to_vec()).is_err() { break } }
        });
        let t0 = Instant::now();
        let mut half: Vec<u8> = Vec::new();
        let mut broke = false;
        while !ending() && t0.elapsed() < Duration::from_millis(LONGEST_MS as u64 + 500) {
            match rx.recv_timeout(Duration::from_millis(30)) {
                Ok(bytes) => {
                    half.extend(bytes);
                    let whole = half.len() / 2 * 2;
                    let chunk: Vec<i16> = half.drain(..whole).collect::<Vec<_>>().chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
                    if take.push(&chunk) != Heard::Going { break }
                }
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => if take.samples.is_empty() && t0.elapsed() > Duration::from_millis(NOBODY_MS as u64) { broke = true; break },
                Err(_) => { broke = true; break }
            }
        }
        let _ = child.kill();
        let _ = child.wait();
        if broke && take.samples.is_empty() { return Err("The microphone could not be opened.".into()) }
        Ok(())
    }
}

fn record(take: &mut Take) -> Result<(), String> { rec::record(take) }
pub fn mic_there() -> bool { rec::mic_there() }

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
pub struct State {
    /// whisper.cpp has a program for this system
    pub supported: bool,
    pub ready: bool,
    pub mic: bool,
    /// download for the small choice and for the better one, what is already here left out
    pub size: u64,
    pub size_better: u64,
}

#[tauri::command(async)]
pub fn dictate_state() -> State {
    let engine = match engine_file() { Some(f) if !engine_there() => f.size, _ => 0 };
    State { supported: engine_file().is_some(), ready: ready_here(), mic: mic_there(), size: engine + BASE.size, size_better: engine + SMALL.size }
}

#[tauri::command]
pub async fn dictate_listen(lang: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || listen_here(&lang)).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
pub struct Level { pub level: f32, pub writing: bool }

#[tauri::command]
pub fn dictate_level() -> Level { Level { level: level(), writing: WRITING.load(Ordering::SeqCst) } }

#[tauri::command]
pub fn dictate_stop() { stop() }

#[tauri::command]
pub fn dictate_cancel() { cancel() }

#[cfg(test)]
mod tests {
    use super::*;

    fn feed(parts: &[(f32, u32)]) -> (Heard, u32, bool) {
        let mut e = Endpoint::default();
        let mut ms = 0;
        for &(v, long) in parts {
            for _ in 0..long / 30 {
                ms += 30;
                let h = e.push(v);
                if h != Heard::Going { return (h, ms, e.spoke) }
            }
        }
        (Heard::Going, ms, e.spoke)
    }

    #[test]
    fn a_microphone_without_any_sound_is_told_apart_from_a_quiet_room() {
        assert!(dead(&vec![1; 32_000]));
        assert!(!dead(&vec![0; 100]), "stopped at once");
        assert!(!dead(&(0..32_000).map(|i| (i % 21) as i16 - 10).collect::<Vec<_>>()));
    }

    #[test]
    fn silence_after_speech_ends_it() {
        let (h, ms, _) = feed(&[(0.002, 600), (0.1, 900), (0.002, 3000)]);
        assert_eq!(h, Heard::Done);
        assert!((2_690..=2_760).contains(&ms), "{ms}");
    }

    #[test]
    fn nobody_speaking_and_a_click_end_after_six_seconds() {
        assert_eq!(feed(&[(0.002, 8000)]), (Heard::Nobody, 6_000, false));
        assert_eq!(feed(&[(0.002, 900), (0.4, 60), (0.002, 8000)]).0, Heard::Nobody);
    }

    #[test]
    fn a_steady_fan_is_not_speech_and_talking_ends_at_twenty_seconds() {
        assert_eq!(feed(&[(0.02, 8000)]).0, Heard::Nobody);
        let mut words = vec![(0.002, 300)];
        for _ in 0..40 { words.extend([(0.1, 600), (0.002, 300)]) }
        let (h, ms, _) = feed(&words);
        assert_eq!(h, Heard::Done);
        assert!((19_980..=20_010).contains(&ms), "{ms}");
    }

    #[test]
    fn talking_from_the_first_moment_still_counts() {
        assert_eq!(feed(&[(0.12, 900), (0.003, 3000)]).0, Heard::Done);
    }

    #[test]
    fn the_wav_is_16k_mono_16_bit_and_long_enough() {
        let w = wav(&[1, -1]);
        assert_eq!(&w[..4], b"RIFF");
        assert_eq!(u16::from_le_bytes([w[22], w[23]]), 1);
        assert_eq!(u32::from_le_bytes([w[24], w[25], w[26], w[27]]), 16_000);
        assert_eq!(u16::from_le_bytes([w[34], w[35]]), 16);
        assert_eq!(w.len(), 44 + 17_600 * 2);
        assert_eq!(u32::from_le_bytes([w[40], w[41], w[42], w[43]]) as usize, w.len() - 44);
    }

    #[test]
    fn notes_of_the_engine_are_not_typed() {
        assert_eq!(clean(" [BLANK_AUDIO]\n"), "");
        assert_eq!(clean("(upbeat music)\n"), "");
        assert_eq!(clean("  Hollow\n Skies *\n"), "Hollow Skies");
        assert_eq!(clean(" ... "), "");
    }

    #[test]
    fn all_app_languages_are_known_to_whisper() {
        for (a, w) in [("de", "de"), ("es", "es"), ("fr", "fr"), ("it", "it"), ("nl", "nl"), ("pl", "pl"), ("pt", "pt"), ("pt-BR", "pt"), ("tr", "tr"), ("en", "en"), ("xx", "auto")] { assert_eq!(whisper_lang(a), w) }
    }

    #[test]
    fn the_downloads_are_pinned() {
        for f in [BASE, SMALL].into_iter().chain(engine_file()) {
            assert!(f.url().starts_with("https://"));
            assert_eq!(f.sha256.len(), 64);
        }
    }

    /// A real run on whisper.cpp's sample, no microphone: the whole download through toolsetup (network) into a
    /// scratch folder, then the sample through the end detection, the private WAV and the engine.
    /// `OBS_DICTATE_DIR=<empty scratch> OBS_DICTATE_WAV=<jfk.wav> cargo test --lib dictate -- --ignored --nocapture`
    #[test]
    #[ignore]
    #[cfg(windows)]
    fn real_engine_reads_the_sample() {
        let scratch = std::env::var("OBS_DICTATE_DIR").expect("OBS_DICTATE_DIR");
        std::env::set_var("LOCALAPPDATA", &scratch);
        if !ready_here() { crate::toolsetup::install_for_test("whisper").expect("install") }
        assert!(ready_here() && engine_starts(&dir().unwrap().join("engine")));
        let raw = std::fs::read(std::env::var("OBS_DICTATE_WAV").expect("OBS_DICTATE_WAV")).unwrap();
        let at = raw.windows(4).position(|w| w == b"data").unwrap() + 8;
        let samples: Vec<i16> = raw[at..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
        let cancel = AtomicBool::new(false);
        let model = format!("models/{}", BASE.name);
        let t0 = Instant::now();
        let whole = say_to_text(&dir().unwrap(), &model, &samples, "en", &cancel).unwrap();
        println!("whole ({:?}): {whole}", t0.elapsed());
        assert!(whole.to_lowercase().contains("ask not what your country can do for you"));
        // as the microphone would deliver it: in small pieces, followed by silence
        let mut take = Take::default();
        let end = samples.iter().copied().chain(std::iter::repeat(0).take(RATE * 3)).collect::<Vec<_>>();
        let how = end.chunks(160).map(|c| take.push(c)).find(|h| *h != Heard::Going);
        println!("ended {how:?} after {:.1} s of {:.1} s", take.samples.len() as f32 / RATE as f32, samples.len() as f32 / RATE as f32);
        assert_eq!(how, Some(Heard::Done));
        println!("until the pause: {}", say_to_text(&dir().unwrap(), &model, &take.samples, "en", &cancel).unwrap());
        assert_eq!(std::fs::read_dir(dir().unwrap().join("tmp")).unwrap().count(), 0, "the sound file stayed");
        // cancelled: nothing comes back and nothing is left
        assert_eq!(say_to_text(&dir().unwrap(), &model, &samples, "en", &AtomicBool::new(true)).unwrap(), "");
        assert_eq!(std::fs::read_dir(dir().unwrap().join("tmp")).unwrap().count(), 0);
        crate::toolsetup::remove("whisper", Path::new(&scratch)).expect("remove");
        assert!(!ready_here() && !dir().unwrap().exists());
    }
}
