//! Voice search: the person says a game's name, Obsydyn finds it in the library.
//! Windows: the offline speech recognizer of the system (Windows.Media.SpeechRecognition) with a list of the
//! library's own game titles, which is far more accurate for names than free dictation. The microphone level
//! comes from Core Audio so the screen can draw a live waveform.
//! Linux: Whisper through speech typing (dictate.rs), once the person has set that up.
//! Nothing is recorded or kept: the recognizer listens until the person stops talking and hands back text.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};

static BUSY: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct TitleMatch { pub index: usize, pub score: f32 }

#[derive(Serialize, Default, Debug)]
pub struct Heard {
    /// what the recognizer understood, empty when it heard nothing
    pub text: String,
    /// high, medium, low, rejected
    pub confidence: String,
    pub matches: Vec<TitleMatch>,
    /// the sentence asks to start a game ("play X") and one title clearly fits: start it without asking
    pub start: bool,
}

#[derive(Serialize, Default, Debug)]
pub struct VoiceInfo {
    /// this system can do voice search at all
    pub supported: bool,
    /// ready, no_mic, mic_denied, no_speech_pack
    pub state: String,
    pub detail: String,
}

// ------------------------------------------------------------ matching spoken words to titles

fn fold(c: char) -> char {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' => 'a', 'ç' => 'c', 'è' | 'é' | 'ê' | 'ë' => 'e', 'ì' | 'í' | 'î' | 'ï' => 'i',
        'ñ' => 'n', 'ò' | 'ó' | 'ô' | 'õ' | 'ö' => 'o', 'ù' | 'ú' | 'û' | 'ü' => 'u', 'ý' | 'ÿ' => 'y', _ => c,
    }
}

fn number_word(w: &str) -> Option<&'static str> {
    Some(match w {
        "zero" => "0", "one" => "1", "two" => "2", "three" => "3", "four" => "4", "five" => "5", "six" => "6", "seven" => "7", "eight" => "8", "nine" => "9", "ten" => "10",
        "eleven" => "11", "twelve" => "12", "thirteen" => "13", "fourteen" => "14", "fifteen" => "15", "sixteen" => "16", "seventeen" => "17", "eighteen" => "18", "nineteen" => "19", "twenty" => "20",
        "ii" => "2", "iii" => "3", "iv" => "4", "vi" => "6", "vii" => "7", "viii" => "8", "ix" => "9", "xi" => "11", "xii" => "12",
        _ => return None,
    })
}

/// Lower case, no accents or punctuation, number words and roman numerals as digits ("Cobalt Run II" and
/// "cobalt run two" read the same).
pub fn tokens(s: &str) -> Vec<String> {
    let flat: String = s.to_lowercase().chars().map(fold).map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    flat.split_whitespace().map(|w| number_word(w).map(String::from).unwrap_or_else(|| w.to_string())).collect()
}

const LEAD: [&str; 20] = ["open", "play", "start", "launch", "find", "search", "run", "show", "spiel", "spiele", "starte", "joue", "lance", "juega", "inicia", "avvia", "gioca", "jogar", "zagraj", "uruchom"];
/// the words that mean "start it now"; "open", "find", "search" and "show" only look it up
const START: [&str; 14] = ["play", "start", "launch", "spiel", "spiele", "starte", "joue", "lance", "juega", "inicia", "avvia", "gioca", "zagraj", "uruchom"];

/// "play hollow skies" with one clear title. A near tie or a weak match asks first.
pub fn clear_start(spoken: &str, matches: &[TitleMatch]) -> bool {
    if !tokens(spoken).first().is_some_and(|w| START.contains(&w.as_str())) { return false }
    let Some(best) = matches.first() else { return false };
    best.score >= 0.9 && matches.get(1).map_or(true, |next| best.score - next.score >= 0.1)
}

/// "open the hollow skies please" -> the words that can be part of a title
fn spoken_tokens(s: &str) -> Vec<String> {
    let mut t = tokens(s);
    while t.first().map(|w| LEAD.contains(&w.as_str()) || w == "for" || w == "me").unwrap_or(false) { t.remove(0); }
    if t.last().map(|w| w == "please").unwrap_or(false) { t.pop(); }
    t
}

fn drop_the(mut t: Vec<String>) -> Vec<String> { if t.len() > 1 && t[0] == "the" { t.remove(0); } t }

fn lev(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut cur = vec![i];
        for j in 1..=b.len() {
            cur.push((prev[j] + 1).min(cur[j - 1] + 1).min(prev[j - 1] + usize::from(a[i - 1] != b[j - 1])));
        }
        prev = cur;
    }
    prev[b.len()]
}

fn same_word(a: &str, b: &str) -> bool { a == b || (a.len() >= 5 && b.len() >= 5 && lev(a, b) <= 1) }

/// 0..1: how well the spoken words fit a title
pub fn score(spoken: &str, title: &str) -> f32 {
    let s = drop_the(spoken_tokens(spoken));
    let t = drop_the(tokens(title));
    if s.is_empty() || t.is_empty() { return 0.0 }
    if s == t { return 1.0 }
    let hit = t.iter().filter(|w| s.iter().any(|x| same_word(x, w))).count() as f32;
    let (p, r) = (hit / s.len() as f32, hit / t.len() as f32);
    let f1 = if p + r > 0.0 { 2.0 * p * r / (p + r) } else { 0.0 };
    let (a, b) = (s.join(" "), t.join(" "));
    let sim = 1.0 - lev(&a, &b) as f32 / a.chars().count().max(b.chars().count()) as f32;
    (0.6 * f1 + 0.4 * sim.max(0.0)).min(0.99)
}

/// The best titles for what was said, best first. Below 0.5 is not a match.
pub fn match_titles(spoken: &str, titles: &[String]) -> Vec<TitleMatch> {
    let mut v: Vec<TitleMatch> = titles.iter().enumerate().map(|(index, t)| TitleMatch { index, score: score(spoken, t) }).filter(|m| m.score >= 0.5).collect();
    v.sort_by(|a, b| b.score.total_cmp(&a.score).then(a.index.cmp(&b.index)));
    v.truncate(5);
    v
}

/// What goes to the recognizer for a title: words only (no trademark signs or colons it would stumble on).
pub fn phrase(title: &str) -> String { title.chars().map(|c| if c.is_alphanumeric() || c == '\'' { c } else { ' ' }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ") }

/// The phrases to listen for: the game titles (once each), what people say around them, and the words for yes and no.
pub fn phrases(titles: &[String]) -> Vec<String> {
    let mut v: Vec<String> = Vec::new();
    for t in titles.iter().take(400) {
        let p = phrase(t);
        if p.is_empty() || v.iter().any(|x| x.eq_ignore_ascii_case(&p)) { continue }
        v.push(p.clone());
        v.push(format!("open {p}"));
        v.push(format!("play {p}"));
        v.push(format!("start {p}"));
    }
    v
}

/// `reg query ... /v Value` for the microphone consent: "Allow" or "Deny"
pub fn parse_consent(out: &str) -> Option<bool> {
    let l = out.lines().find(|l| l.trim_start().starts_with("Value"))?;
    let v = l.split_whitespace().last()?;
    match v { "Allow" => Some(true), "Deny" => Some(false), _ => None }
}

// ------------------------------------------------------------ Windows

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{HSTRING, Interface};
    use windows::Foundation::TimeSpan;
    use windows::Media::SpeechRecognition::*;
    use windows::Win32::Media::Audio::{eCapture, eConsole, Endpoints::IAudioMeterInformation, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    use std::os::windows::process::CommandExt;

    fn meter() -> windows::core::Result<IAudioMeterInformation> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let dev = en.GetDefaultAudioEndpoint(eCapture, eConsole)?;
            dev.Activate(CLSCTX_ALL, None)
        }
    }

    pub fn level() -> f32 { meter().and_then(|m| unsafe { m.GetPeakValue() }).unwrap_or(0.0) }

    fn consent(root: &str) -> Option<bool> {
        let key = format!(r"{root}\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone");
        let o = std::process::Command::new("reg").args(["query", &key, "/v", "Value"]).creation_flags(0x0800_0000).output().ok()?;
        parse_consent(&String::from_utf8_lossy(&o.stdout))
    }

    pub fn info() -> VoiceInfo {
        let mut v = VoiceInfo { supported: true, state: "ready".into(), detail: String::new() };
        if meter().is_err() { v.state = "no_mic".into(); v.detail = "No microphone found. Plug in a headset or turn on a microphone in Windows Sound settings.".into(); return v }
        // the per-machine switch and the one for the person; desktop apps are covered by the same value
        if consent("HKLM") == Some(false) || consent("HKCU") == Some(false) {
            v.state = "mic_denied".into();
            v.detail = "Windows is not letting apps use the microphone. Turn it on in Settings, Privacy and security, Microphone.".into();
        }
        v
    }

    fn span(secs: f64) -> TimeSpan { TimeSpan { Duration: (secs * 10_000_000.0) as i64 } }

    fn fail(e: windows::core::Error) -> String {
        match e.code().0 as u32 {
            0x80045509 => "Free speech needs Online speech recognition in Windows Settings, Privacy and security, Speech. Saying a game's name works without it.".into(),
            0x8004503A | 0x80045501 => "Windows has no speech language installed for this language. Add it in Settings, Time and language, Speech.".into(),
            0x80070005 | 0x800710DD => "Windows is not letting apps use the microphone. Turn it on in Settings, Privacy and security, Microphone.".into(),
            _ => "Speech recognition could not start.".into(),
        }
    }

    /// free: any words (dictation). Otherwise only the given phrases are listened for.
    pub fn listen(phrases: Vec<String>, free: bool) -> Result<(String, String), String> {
        unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); }
        let rec = SpeechRecognizer::new().map_err(fail)?;
        if !free {
            if phrases.is_empty() { return Err("Nothing to listen for".into()) }
            let words: Vec<HSTRING> = phrases.iter().map(|p| HSTRING::from(p.as_str())).collect();
            let list = windows_collections::IIterable::<HSTRING>::from(words);
            let c = SpeechRecognitionListConstraint::CreateWithTag(&list, &HSTRING::from("titles")).map_err(fail)?;
            rec.Constraints().and_then(|cs| cs.Append(&c.cast::<ISpeechRecognitionConstraint>()?)).map_err(fail)?;
        }
        let comp = rec.CompileConstraintsAsync().and_then(|o| o.join()).map_err(fail)?;
        if comp.Status().map_err(fail)? != SpeechRecognitionResultStatus::Success { return Err("Speech recognition could not start.".into()) }
        if let Ok(t) = rec.Timeouts() {
            let _ = t.SetInitialSilenceTimeout(span(7.0));
            let _ = t.SetEndSilenceTimeout(span(1.1));
            let _ = t.SetBabbleTimeout(span(5.0));
        }
        let op = rec.RecognizeAsync().map_err(fail)?;
        // AsyncStatus::Started is 0
        while op.Status().map_err(fail)?.0 == 0 {
            if CANCEL.load(Ordering::Relaxed) { let _ = op.Cancel(); return Ok((String::new(), "rejected".into())) }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        let r = op.GetResults().map_err(fail)?;
        let status = r.Status().map_err(fail)?;
        if status == SpeechRecognitionResultStatus::TimeoutExceeded || status == SpeechRecognitionResultStatus::UserCanceled { return Ok((String::new(), "rejected".into())) }
        if status == SpeechRecognitionResultStatus::MicrophoneUnavailable { return Err("No microphone found. Plug in a headset or turn on a microphone in Windows Sound settings.".into()) }
        let conf = match r.Confidence().map_err(fail)? {
            SpeechRecognitionConfidence::High => "high",
            SpeechRecognitionConfidence::Medium => "medium",
            SpeechRecognitionConfidence::Low => "low",
            _ => "rejected",
        };
        Ok((r.Text().map(|t| t.to_string()).unwrap_or_default(), conf.into()))
    }
}

// ------------------------------------------------------------ Linux

#[cfg(not(windows))]
mod imp {
    use super::*;
    const WHY: &str = "Set up speech typing first: press the microphone key on the on-screen keyboard.";
    pub fn level() -> f32 { crate::dictate::level() }
    /// Linux listens through speech typing (dictate.rs) once that is set up.
    pub fn info() -> VoiceInfo {
        if !crate::dictate::ready_here() { return VoiceInfo { supported: false, state: "unsupported".into(), detail: WHY.into() } }
        if !crate::dictate::mic_there() { return VoiceInfo { supported: true, state: "no_mic".into(), detail: "No microphone found.".into() } }
        VoiceInfo { supported: true, state: "ready".into(), detail: String::new() }
    }
    /// Whisper hears any words; the titles are matched afterwards. The "yes" and "no" words are English.
    pub fn listen(phrases: Vec<String>, _free: bool) -> Result<(String, String), String> {
        let answer = phrases.iter().any(|p| p == "yes");
        let mut text = crate::dictate::listen_here(if answer { "en" } else { "auto" })?;
        text = text.trim_end_matches(['.', '!', '?', ',']).to_string();
        let confidence = if text.is_empty() { "rejected" } else { "medium" };
        Ok((text, confidence.into()))
    }
}

pub fn info() -> VoiceInfo { imp::info() }
pub fn level() -> f32 { imp::level() }

/// Listens once. `titles` are the library's game names; `free` listens for any words instead; `words` listens
/// for exactly those (the "yes" that confirms). Returns what was heard and the best matching titles.
pub fn listen(titles: Vec<String>, words: Vec<String>, free: bool) -> Result<Heard, String> {
    if BUSY.swap(true, Ordering::SeqCst) { return Err("Already listening".into()) }
    CANCEL.store(false, Ordering::SeqCst);
    let list = if words.is_empty() { phrases(&titles) } else { words };
    let r = imp::listen(list, free);
    BUSY.store(false, Ordering::SeqCst);
    let (text, confidence) = r?;
    let matches = if text.is_empty() { vec![] } else { match_titles(&text, &titles) };
    // a recogniser that is unsure never starts anything on its own
    let start = confidence != "low" && confidence != "rejected" && clear_start(&text, &matches);
    Ok(Heard { text, confidence, matches, start })
}

pub fn cancel() {
    CANCEL.store(true, Ordering::SeqCst);
    #[cfg(not(windows))]
    crate::dictate::cancel();
}

/// Text that was already recognized somewhere else (the phone's speech recognition), matched to the library.
#[tauri::command(async)]
pub fn voice_match(text: String, titles: Vec<String>) -> Heard {
    let text: String = text.chars().filter(|c| !c.is_control()).take(200).collect();
    let matches = if text.trim().is_empty() { vec![] } else { match_titles(&text, &titles) };
    // the phone's recognizer reports no confidence that is comparable: a clear match is "high"
    let confidence = match matches.first() { Some(m) if m.score >= 0.9 => "high", Some(_) => "medium", None => "rejected" };
    let start = clear_start(&text, &matches);
    Heard { text, confidence: confidence.into(), matches, start }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn titles() -> Vec<String> {
        ["Hollow Skies", "Cobalt Run 2", "The Witcher 3: Wild Hunt", "Ember Court", "Nine Rivers", "Minecraft Bedrock", "Sid Meier's Civilization VI", "Hollow Knight"].iter().map(|s| s.to_string()).collect()
    }
    fn best(said: &str) -> Option<usize> { match_titles(said, &titles()).first().map(|m| m.index) }

    #[test]
    fn an_exact_name_wins_with_or_without_the_open_word() {
        assert_eq!(best("hollow skies"), Some(0));
        assert_eq!(best("Open Hollow Skies please"), Some(0));
        assert_eq!(best("play ember court"), Some(3));
        assert_eq!(match_titles("hollow skies", &titles())[0].score, 1.0);
    }

    #[test]
    fn numbers_can_be_spoken_or_roman() {
        assert_eq!(best("cobalt run two"), Some(1));
        assert_eq!(best("civilization six"), Some(6));
        assert_eq!(best("witcher three wild hunt"), Some(2));
        assert_eq!(best("the witcher 3"), Some(2));
    }

    #[test]
    fn a_near_miss_still_finds_the_game() {
        assert_eq!(best("hollow skis"), Some(0));
        assert_eq!(best("mine craft bedrock"), Some(5));
        assert_eq!(best("nine river"), Some(4));
    }

    #[test]
    fn a_partial_name_is_ranked_but_unrelated_words_are_not_a_match() {
        let m = match_titles("hollow", &titles());
        assert_eq!(m.len(), 2);
        assert!(m.iter().any(|x| x.index == 0) && m.iter().any(|x| x.index == 7));
        assert!(match_titles("banana smoothie", &titles()).is_empty());
        assert!(match_titles("", &titles()).is_empty());
    }

    #[test]
    fn accents_and_punctuation_do_not_matter() {
        let t = vec!["Pokémon: Rouge".to_string(), "Ōkami HD".to_string()];
        assert_eq!(match_titles("pokemon rouge", &t)[0].index, 0);
    }

    #[test]
    fn phrases_are_clean_and_not_repeated() {
        let p = phrases(&["Doom™: Eternal".to_string(), "doom eternal".to_string(), "".to_string()]);
        assert_eq!(p, vec!["Doom Eternal", "open Doom Eternal", "play Doom Eternal", "start Doom Eternal"]);
        assert_eq!(phrase("Sid Meier's Civilization VI"), "Sid Meier's Civilization VI");
    }

    #[test]
    fn one_sentence_starts_only_a_clear_match() {
        let start = |said: &str| clear_start(said, &match_titles(said, &titles()));
        assert!(start("play Hollow Skies"));
        assert!(start("start the witcher three wild hunt please"));
        assert!(start("starte Ember Court"));
        assert!(!start("open Hollow Skies"), "open only shows the result");
        assert!(!start("hollow skies"), "a bare name asks first");
        assert!(!start("play hollow"), "two games fit");
        assert!(!start("play banana smoothie"));
        assert!(!start(""));
    }

    #[test]
    fn microphone_consent_is_read_from_the_registry_text() {
        let allow = "\r\nHKEY_CURRENT_USER\\Software\\...\\microphone\r\n    Value    REG_SZ    Allow\r\n";
        assert_eq!(parse_consent(allow), Some(true));
        assert_eq!(parse_consent(&allow.replace("Allow", "Deny")), Some(false));
        assert_eq!(parse_consent("ERROR: The system was unable to find the specified registry key"), None);
    }
}
