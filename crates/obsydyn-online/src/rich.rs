//! What a chat message carries next to `text`: media, sticker, effects, "take back" and reactions. A port of
//! the website's `media/payload.ts`, `media/types.ts` and `effects/model.ts`; the keys are the wire keys.
//! Everything here comes from another person: unknown kinds, ids, sizes and shapes are dropped.

use serde::Serialize;
use serde_json::{json, Map, Value};

/// The whole sealed payload of a message with media or effects.
pub const MAX_PAYLOAD: usize = 11_000;
pub const REACTIONS: [&str; 6] = ["heart", "up", "thumbdown", "laugh", "exclaim", "ask"];
pub const STICKERS: [&str; 36] = ["yes", "no", "soon", "gg", "lol", "go", "wait", "thanks", "gn", "hi", "wow", "win", "morning", "birthday", "love", "sorry", "pizza", "coffee", "rage", "afk", "sad", "angry", "tired", "playing", "onemore", "lag", "back", "online", "party", "luck", "wp", "congrats", "facepalm", "thinking", "fire", "call"];
const TEXT_FX: [&str; 18] = ["big", "small", "shake", "nod", "explode", "ripple", "bloom", "jitter", "glow", "type", "prism", "fall", "beat", "glitch", "b", "i", "u", "s"];
const BUBBLE: [&str; 8] = ["slam", "loud", "gentle", "ink", "frost", "shatter", "float", "neon"];
const SCREEN: [&str; 10] = ["shards", "beam", "echo", "stars", "fireworks", "aurora", "snow", "confetti", "rain", "comet"];
const MAX_RANGES: usize = 24;
const MAX_ITEMS: usize = 10;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Preview {
    pub w: u32,
    pub h: u32,
    pub d: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MediaItem {
    pub id: String,
    pub kind: String,
    pub mime: String,
    pub size: u64,
    pub w: u32,
    pub h: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dur: Option<u32>,
    pub key: String,
    pub hash: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<Preview>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Fx {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub r: Vec<(u32, u32, String)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub b: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub s: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Del {
    pub id: String,
    pub at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct React {
    pub id: String,
    /// "" takes the reaction back
    pub r: String,
}

/// "A game on my PC": a name and the store's public id, nothing that could be run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PlayGame {
    pub n: String,
    /// "steam", "epic", "gog" or ""
    pub k: String,
    pub i: String,
    /// a small cover as base64 JPEG, for a friend who does not have the game
    #[serde(skip_serializing_if = "Option::is_none")]
    pub p: Option<String>,
}

pub const MESSAGE_PIC_MAX: usize = 8000;

/// Base64 that starts like a JPEG, nothing else (the same check as web/src/lib/pics/pack.ts).
fn message_pic(v: Option<&Value>) -> Option<String> {
    let s = v?.as_str()?;
    let body = s.trim_end_matches('=');
    (s.len() <= MESSAGE_PIC_MAX && s.starts_with("/9j/") && s.len() - body.len() <= 2 && body.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/'))
        .then(|| s.to_string())
}

pub const GAME_NAME: usize = 80;

/// Control characters, and the ones that turn a line of text around.
fn unseen(c: char) -> bool {
    c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
}

fn play_game(v: Option<&Value>) -> Option<PlayGame> {
    let v = v?.as_object()?;
    let raw = v.get("n")?.as_str()?;
    if raw.encode_utf16().count() > 400 { return None }
    let clean: String = raw.chars().filter(|c| !unseen(*c)).collect();
    let n: String = clean.trim().chars().take(GAME_NAME).collect::<String>().trim().to_string();
    if n.is_empty() { return None }
    let k = match v.get("k") { None => "", Some(k) => k.as_str()? };
    if k.is_empty() { return Some(PlayGame { n, k: String::new(), i: String::new(), p: message_pic(v.get("p")) }) }
    let i = v.get("i")?.as_str()?;
    let digits = |max: usize| !i.is_empty() && i.len() <= max && i.bytes().all(|b| b.is_ascii_digit());
    let ok = match k {
        "steam" => digits(10),
        "gog" => digits(20),
        "epic" => !i.is_empty() && i.len() <= 64 && chars_ok(i),
        _ => false,
    };
    ok.then(|| PlayGame { n, k: k.to_string(), i: i.to_string(), p: message_pic(v.get("p")) })
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Extras {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media: Option<Vec<MediaItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sticker: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fx: Option<Fx>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pg: Option<PlayGame>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub del: Option<Del>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub re: Option<React>,
    /// the text is only there for an older app
    #[serde(skip)]
    pub nc: bool,
}

impl Extras {
    /// A delete or a reaction: never shown as a message of its own.
    pub fn is_control(&self) -> bool {
        self.del.is_some() || self.re.is_some()
    }
}

fn chars_ok(s: &str) -> bool {
    s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}
fn str_in<'a>(v: Option<&'a Value>, min: usize, max: usize) -> Option<&'a str> {
    v?.as_str().filter(|s| (min..=max).contains(&s.len()) && chars_ok(s))
}
fn one_of(v: Option<&Value>, list: &[&str]) -> Option<String> {
    v?.as_str().filter(|s| list.contains(s)).map(str::to_string)
}
/// a whole number as JavaScript's `Number.isInteger` sees it
fn int(v: Option<&Value>, min: u64, max: u64) -> Option<u64> {
    let n = v?.as_f64()?;
    (n.fract() == 0.0 && n >= min as f64 && n <= max as f64).then_some(n as u64)
}

fn preview(v: Option<&Value>) -> Option<Preview> {
    let [w, h, d] = v?.as_array()?.as_slice() else { return None };
    let (w, h) = (int(Some(w), 1, 32)? as u32, int(Some(h), 1, 32)? as u32);
    let d = str_in(Some(d), (w * h * 4) as usize, (w * h * 4) as usize)?;
    Some(Preview { w, h, d: d.to_string() })
}

fn item(v: &Value) -> Option<MediaItem> {
    let kind = one_of(v.get("k"), &["photo", "video", "gif"])?;
    let (mimes, max_bytes): (&[&str], u64) = match kind.as_str() {
        "photo" => (&["image/jpeg", "image/webp"], 15 << 20),
        "gif" => (&["image/gif"], 15 << 20),
        _ => (&["video/mp4", "video/quicktime", "video/webm"], 210 << 20),
    };
    let (w, h) = (int(v.get("w"), 1, 8192)?, int(v.get("h"), 1, 8192)?);
    if w * h > 40_000_000 {
        return None;
    }
    let dur = (kind == "video").then(|| v.get("d").and_then(Value::as_f64)).flatten().filter(|d| (0.0..86_400.0).contains(d)).map(|d| d.round() as u32);
    Some(MediaItem {
        id: str_in(v.get("i"), 16, 32)?.to_string(),
        mime: one_of(v.get("m"), mimes)?,
        size: int(v.get("s"), 1, max_bytes)?,
        w: w as u32,
        h: h as u32,
        dur,
        key: str_in(v.get("key"), 43, 43)?.to_string(),
        hash: str_in(v.get("x"), 43, 43)?.to_string(),
        preview: preview(v.get("p")),
        kind,
    })
}

/// An album is all or nothing: one bad entry makes the whole list unusable.
fn media(v: Option<&Value>) -> Option<Vec<MediaItem>> {
    let list = v?.as_array()?;
    if list.is_empty() || list.len() > MAX_ITEMS {
        return None;
    }
    let items: Vec<MediaItem> = list.iter().map(item).collect::<Option<_>>()?;
    let ids: std::collections::HashSet<&str> = items.iter().map(|i| i.id.as_str()).collect();
    (ids.len() == items.len()).then_some(items)
}

/// Ranges count UTF-16 units, as the website's strings do.
fn fx(v: Option<&Value>, len: u64) -> Option<Fx> {
    let o = v?;
    let r: Vec<(u32, u32, String)> = o.get("r").and_then(Value::as_array).map(|list| {
        list.iter().take(MAX_RANGES).filter_map(|x| {
            let [a, b, f] = x.as_array()?.as_slice() else { return None };
            let (a, b) = (int(Some(a), 0, len)?, int(Some(b), 0, len)?);
            (a < b).then(|| one_of(Some(f), &TEXT_FX).map(|f| (a as u32, b as u32, f)))?
        }).collect()
    }).unwrap_or_default();
    let out = Fx { r, b: one_of(o.get("b"), &BUBBLE), s: one_of(o.get("s"), &SCREEN) };
    (!out.r.is_empty() || out.b.is_some() || out.s.is_some()).then_some(out)
}

/// The extras of an opened payload; anything that does not check out is left away and the text remains.
pub fn read(p: &Value, text: &str) -> Extras {
    let pair = |key: &str| p.get(key).and_then(Value::as_array).filter(|a| a.len() >= 2);
    let target = |v: &Value| str_in(Some(v), 8, 40).map(str::to_string);
    let mut out = Extras {
        media: media(p.get("media")),
        sticker: one_of(p.get("st"), &STICKERS),
        fx: fx(p.get("fx"), text.encode_utf16().count() as u64),
        pg: play_game(p.get("pg")),
        del: pair("del").and_then(|a| Some(Del { id: target(&a[0])?, at: a[1].as_f64().filter(|n| n.is_finite())? as i64 })),
        re: pair("re").and_then(|a| {
            let r = a[1].as_str().filter(|r| r.is_empty() || REACTIONS.contains(r))?;
            Some(React { id: target(&a[0])?, r: r.to_string() })
        }),
        nc: false,
    };
    out.nc = p.get("nc").and_then(Value::as_f64) == Some(1.0) && (out.media.is_some() || out.sticker.is_some() || out.pg.is_some());
    out
}

/// The object that gets sealed; `key` is "to" (the other person) or "g" (the group).
pub fn wire(text: &str, x: &Extras, key: &str, conv: &str) -> Value {
    let mut o = Map::new();
    o.insert("t".into(), "text".into());
    o.insert("text".into(), text.into());
    o.insert(key.into(), conv.into());
    if let Some(media) = &x.media {
        let list: Vec<Value> = media.iter().map(|m| {
            let mut v = json!({ "i": m.id, "k": m.kind, "m": m.mime, "s": m.size, "w": m.w, "h": m.h, "key": m.key, "x": m.hash });
            if let Some(d) = m.dur { v["d"] = d.into(); }
            if let Some(p) = &m.preview { v["p"] = json!([p.w, p.h, p.d]); }
            v
        }).collect();
        o.insert("media".into(), list.into());
    }
    if let Some(s) = &x.sticker { o.insert("st".into(), s.as_str().into()); }
    if let Some(f) = &x.fx { o.insert("fx".into(), serde_json::to_value(f).unwrap_or_default()); }
    if let Some(g) = &x.pg { o.insert("pg".into(), serde_json::to_value(g).unwrap_or(Value::Null)); }
    if let Some(d) = &x.del { o.insert("del".into(), json!([d.id, d.at])); }
    if let Some(r) = &x.re { o.insert("re".into(), json!([r.id, r.r])); }
    if x.nc { o.insert("nc".into(), 1.into()); }
    Value::Object(o)
}

/// What the page asks to send, in wire keys. Refused (`None`) when any part of it does not check out, so that
/// nothing is silently sent differently from what was meant.
pub fn outgoing(v: &Value, text: &str) -> Option<Extras> {
    let x = read(v, text);
    let asked = |k: &str| v.get(k).is_some_and(|f| !f.is_null());
    let ok = asked("media") == x.media.is_some() && asked("st") == x.sticker.is_some() && asked("fx") == x.fx.is_some() && asked("pg") == x.pg.is_some() && asked("del") == x.del.is_some() && asked("re") == x.re.is_some();
    ok.then_some(x)
}

#[cfg(test)]
#[path = "rich_tests.rs"]
mod tests;
