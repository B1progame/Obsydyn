//! "Get my history from my other device": one device of an account hands its kept messages to another one,
//! sealed end to end. The same protocol and message form as the website (web/src/lib/history.ts, worker
//! history.ts). The server only holds sealed pieces until the new device has picked them up.
//!
//! What came over is kept in one file, sealed with this device's own key: the server has no copy of those
//! messages for this PC.

use crate::client::{checked, Client};
use crate::{crypto, ChatMessage, Device, Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;

/// Plain bytes per piece.
pub const PART_BYTES: usize = 28_000;
/// The server's limit of pieces.
pub const MAX_PARTS: usize = 120;
/// What a chat keeps on a device.
pub const KEPT: usize = 100;
/// What the server keeps, and so what a device keeps of it.
pub const DAYS: i64 = 30;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Ask {
    pub id: String,
    /// The device that wants the history.
    pub device: String,
    /// The one that answered, "" while nobody has.
    #[serde(default)]
    pub from: String,
    /// "open", "sending", "sent" or "denied".
    pub state: String,
    #[serde(default)]
    pub total: u32,
    #[serde(default)]
    pub at: i64,
    /// Pieces waiting; only told to the receiving device.
    #[serde(default)]
    pub parts: Vec<u32>,
}

/// One chat in the website's message form.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Chat {
    pub conv: String,
    pub msgs: Vec<Value>,
}

/// What was brought over to this PC, and for whom.
#[derive(Default, Deserialize, Serialize)]
pub struct Kept {
    pub user: String,
    pub chats: BTreeMap<String, Vec<Value>>,
}

#[derive(Deserialize)]
struct Asks {
    #[serde(default)]
    asks: Vec<Ask>,
}

#[derive(Deserialize)]
struct Id {
    id: String,
}

#[derive(Deserialize)]
struct Part {
    blob: String,
    from: String,
}

#[derive(Deserialize)]
struct Box_ {
    #[serde(default)]
    ask: String,
    #[serde(default)]
    chats: Vec<Value>,
}

fn size(v: &Value) -> usize {
    v.to_string().len()
}

/// Cut into pieces; the order of the chats and of their messages stays.
pub fn pieces(chats: &[Chat], max: usize) -> Vec<Vec<Chat>> {
    let (mut out, mut part, mut used): (Vec<Vec<Chat>>, Vec<Chat>, usize) = (Vec::new(), Vec::new(), 0);
    for c in chats {
        let mut open = false;
        for m in &c.msgs {
            let n = size(m) + 1;
            if used > 0 && used + n > max {
                out.push(std::mem::take(&mut part));
                used = 0;
                open = false;
            }
            if !open {
                part.push(Chat { conv: c.conv.clone(), msgs: Vec::new() });
                used += c.conv.len() + 24;
                open = true;
            }
            if let Some(last) = part.last_mut() {
                last.msgs.push(m.clone());
            }
            used += n;
        }
    }
    if !part.is_empty() {
        out.push(part);
    }
    out
}

fn text<'a>(m: &'a Value, key: &str) -> Option<&'a str> {
    m.get(key).and_then(Value::as_str)
}
fn at(m: &Value) -> i64 {
    m.get("at").and_then(Value::as_f64).unwrap_or(0.0) as i64
}
fn yes(m: &Value, key: &str) -> bool {
    m.get(key).and_then(Value::as_bool) == Some(true)
}

const CONTENT: [&str; 6] = ["media", "sticker", "pg", "fx", "rx", "dev"];

/// Only the quiet line is left of a message taken back.
fn empty(m: &mut Map<String, Value>) {
    for k in CONTENT {
        m.remove(k);
    }
    m.insert("text".into(), json!(""));
    m.insert("bad".into(), json!(false));
    m.insert("gone".into(), json!(true));
}

fn sort(list: &mut Vec<Value>) {
    list.sort_by(|a, b| at(a).cmp(&at(b)).then_with(|| text(a, "id").cmp(&text(b, "id"))));
    if list.len() > KEPT {
        list.drain(..list.len() - KEPT);
    }
}

fn position(list: &[Value], id: &str) -> Option<usize> {
    list.iter().position(|m| text(m, "id") == Some(id))
}

/// Puts the messages of another device into a chat: never twice, a message taken back stays taken back, and
/// what is here already is not overwritten. Returns how many were not here before.
pub fn import_into(list: &mut Vec<Value>, incoming: &[Value], me: &str) -> usize {
    let mut added = 0;
    for raw in incoming {
        let (Some(id), Some(from), Some(_), Some(_)) =
            (text(raw, "id").filter(|i| !i.is_empty()), text(raw, "from"), raw.get("at").and_then(Value::as_f64), text(raw, "text"))
        else {
            continue;
        };
        let Some(mut m) = raw.as_object().cloned() else { continue };
        for k in ["fresh", "offline", "bad"] {
            m.remove(k);
        }
        m.insert("mine".into(), json!(from == me));
        m.insert("old".into(), json!(true));
        let cid = text(raw, "cid").filter(|c| !c.is_empty());
        let have = position(list, id).or_else(|| cid.and_then(|c| list.iter().position(|x| text(x, "cid") == Some(c) && text(x, "from") == Some(from))));
        let Some(i) = have else {
            list.push(Value::Object(m));
            added += 1;
            continue;
        };
        if yes(&list[i], "gone") || text(&list[i], "from") != Some(from) {
            continue;
        }
        let bad = yes(&list[i], "bad");
        let Some(have) = list[i].as_object_mut() else { continue };
        if m.get("gone") == Some(&json!(true)) {
            empty(have);
        } else if bad {
            have.extend(m);
            have.insert("bad".into(), json!(false));
            added += 1;
        } else {
            if let Some(Value::Object(theirs)) = m.get("rx") {
                let mut rx = theirs.clone();
                if let Some(Value::Object(mine)) = have.get("rx") {
                    rx.extend(mine.clone());
                }
                have.insert("rx".into(), Value::Object(rx));
            }
            if have.get("mine") == Some(&json!(true)) && m.get("status") == Some(&json!("delivered")) {
                have.insert("status".into(), json!("delivered"));
            }
        }
    }
    sort(list);
    added
}

/// A delete or a reaction, applied to the list (never a line of its own, except the quiet one of a message
/// taken back). False: `m` is neither.
fn control(list: &mut Vec<Value>, m: &ChatMessage) -> bool {
    if let Some(del) = &m.extras.del {
        let del = json!(del);
        let id = text(&del, "id").unwrap_or_default().to_string();
        match position(list, &id) {
            Some(i) => {
                if text(&list[i], "from") == Some(m.from.as_str()) {
                    if let Some(o) = list[i].as_object_mut() {
                        empty(o);
                    }
                }
            }
            None => list.push(json!({ "id": id, "from": m.from, "mine": m.mine, "at": m.at, "text": "", "gone": true })),
        }
        return true;
    }
    let Some(re) = &m.extras.re else { return false };
    let re = json!(re);
    let found = position(list, text(&re, "id").unwrap_or_default());
    if let Some(o) = found.filter(|i| !yes(&list[*i], "gone")).and_then(|i| list[i].as_object_mut()) {
        let mut rx = o.get("rx").and_then(Value::as_object).cloned().unwrap_or_default();
        match text(&re, "r").filter(|r| !r.is_empty()) {
            Some(r) => rx.insert(m.from.clone(), json!(r)),
            None => rx.remove(&m.from),
        };
        if rx.is_empty() {
            o.remove("rx");
        } else {
            o.insert("rx".into(), Value::Object(rx));
        }
    }
    true
}

/// A chat as the server has it for this device, in the website's form: deletions and reactions applied,
/// what cannot be read or has run out left out.
pub fn from_server(messages: &[ChatMessage], delivered: &[String], too_old: i64) -> Vec<Value> {
    let mut list: Vec<Value> = Vec::new();
    let mut ordered: Vec<&ChatMessage> = messages.iter().collect();
    ordered.sort_by_key(|m| m.at);
    for m in ordered {
        if control(&mut list, m) {
            continue;
        }
        let Some(words) = &m.text else { continue };
        if position(&list, &m.id).is_some() {
            continue;
        }
        let mut o = match json!(m.extras) {
            Value::Object(o) => o,
            _ => Map::new(),
        };
        o.insert("id".into(), json!(m.id));
        o.insert("from".into(), json!(m.from));
        o.insert("mine".into(), json!(m.mine));
        o.insert("at".into(), json!(m.at));
        o.insert("text".into(), json!(words));
        if m.extras.media.is_some() {
            o.insert("dev".into(), json!(m.from_device));
        }
        if m.mine {
            o.insert("status".into(), json!(if delivered.contains(&m.id) { "delivered" } else { "sent" }));
        }
        list.push(Value::Object(o));
    }
    list.retain(|m| at(m) > too_old);
    sort(&mut list);
    list
}

impl Kept {
    /// What is kept for `user`. No file, or another account's: empty. A file that cannot be read is an error,
    /// never silently replaced.
    pub fn load(path: &Path, client: &Client) -> Result<Kept> {
        let empty = Kept { user: client.user_id().to_string(), chats: BTreeMap::new() };
        let blob = match std::fs::read_to_string(path) {
            Ok(b) => b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(empty),
            Err(_) => return Err(Error::Crypto),
        };
        let key = client.key();
        let plain = crypto::open(blob.trim(), key, &key.public_b64())?;
        let kept: Kept = serde_json::from_slice(&plain).map_err(|_| Error::Crypto)?;
        Ok(if kept.user == empty.user { kept } else { empty })
    }

    pub fn save(&self, path: &Path, client: &Client) -> Result<()> {
        let key = client.key();
        let plain = serde_json::to_vec(self).map_err(|_| Error::Protocol)?;
        let blob = crypto::seal(&plain, key, &key.public_b64())?;
        let full = |_| Error::Network("disk".into());
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(full)?;
        }
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, blob).map_err(full)?;
        std::fs::rename(&tmp, path).map_err(full)
    }

    /// Deletes and reactions that reach this PC also count for what was brought over: the server drops them
    /// after a while. True: something changed.
    pub fn heard(&mut self, messages: &[ChatMessage]) -> bool {
        let mut changed = false;
        for m in messages {
            let Some(list) = self.chats.get_mut(&m.conv) else { continue };
            let target = m.extras.del.as_ref().map(|d| json!(d)).or_else(|| m.extras.re.as_ref().map(|r| json!(r)));
            let Some(i) = target.and_then(|t| position(list, text(&t, "id")?)) else { continue };
            let before = list[i].clone();
            control(list, m);
            changed |= position(list, text(&before, "id").unwrap_or_default()).is_none_or(|i| list[i] != before);
        }
        changed
    }

    /// Drops what has run out.
    pub fn trim(&mut self, too_old: i64) {
        self.chats.retain(|_, list| {
            list.retain(|m| at(m) > too_old);
            !list.is_empty()
        });
    }

    /// Takes a message out (deleted for this person) or leaves only its line (taken back). False: not here.
    pub fn forget(&mut self, id: &str, line_stays: bool) -> bool {
        for list in self.chats.values_mut() {
            if let Some(i) = position(list, id) {
                match list[i].as_object_mut() {
                    Some(o) if line_stays => empty(o),
                    _ => drop(list.remove(i)),
                }
                return true;
            }
        }
        false
    }
}

impl Client {
    pub fn history_asks(&self) -> Result<Vec<Ask>> {
        let a: Asks = self.fetch("GET", "/api/history")?;
        Ok(a.asks)
    }

    /// Without a device this PC asks for itself; with one, this PC offers its history to it.
    pub fn history_ask(&self, device: Option<&str>) -> Result<String> {
        let body = match device {
            Some(d) => json!({ "device": checked(d)? }),
            None => json!({}),
        };
        let v = self.request("POST", "/api/history", Some(&body))?;
        serde_json::from_value::<Id>(v).map(|i| i.id).map_err(|_| Error::Protocol)
    }

    pub fn history_cancel(&self, id: &str) -> Result<()> {
        self.send("DELETE", &format!("/api/history/{}", checked(id)?), None)
    }

    pub fn history_deny(&self, id: &str) -> Result<()> {
        self.send("POST", &format!("/api/history/{}/deny", checked(id)?), Some(&json!({})))
    }

    /// The other devices of this account that are confirmed: the only ones history goes to or comes from.
    pub fn other_devices(&self) -> Result<Vec<Device>> {
        self.me()?;
        Ok(self.own_devices().into_iter().filter(|(d, ok)| *ok && d.id != self.device_id()).map(|(d, _)| d).collect())
    }

    /// True on a device that is new (30 days) while the account has older confirmed ones.
    pub fn newer_than_others(&self) -> Result<bool> {
        let me: Value = self.request("GET", "/api/me", None)?;
        let devices = me["devices"].as_array().cloned().unwrap_or_default();
        let made = |d: &Value| d.get("created_at").or_else(|| d.get("createdAt")).and_then(Value::as_i64).unwrap_or(0);
        let confirmed = |d: &Value| !matches!(d.get("revoked"), Some(Value::Bool(true))) && d["revoked"].as_i64().unwrap_or(0) == 0 && (d["approved"] == Value::Bool(true) || d["approved"].as_i64() == Some(1));
        let Some(mine) = devices.iter().find(|d| d["id"] == self.device_id()).map(made) else { return Ok(false) };
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
        Ok(now - mine < 30 * 86_400_000 && devices.iter().any(|d| d["id"] != self.device_id() && confirmed(d) && made(d) < mine))
    }

    /// Lays `chats` on the server, sealed for device `to`. `progress(done, total)` after every piece.
    pub fn history_send(&self, id: &str, to: &str, chats: &[Chat], mut progress: impl FnMut(usize, usize)) -> Result<()> {
        let id = checked(id)?;
        let target = self.other_devices()?.into_iter().find(|d| d.id == to).ok_or(Error::Protocol)?;
        let mut parts = pieces(chats, PART_BYTES);
        parts.truncate(MAX_PARTS);
        self.send("POST", &format!("/api/history/{id}/begin"), Some(&json!({})))?;
        progress(0, parts.len());
        for (seq, part) in parts.iter().enumerate() {
            let plain = serde_json::to_vec(&json!({ "v": 1, "ask": id, "chats": part })).map_err(|_| Error::Protocol)?;
            let blob = crypto::seal(&plain, self.key(), &target.public_key)?;
            self.send("PUT", &format!("/api/history/{id}/part"), Some(&json!({ "seq": seq, "blob": blob })))?;
            progress(seq + 1, parts.len());
        }
        self.send("POST", &format!("/api/history/{id}/done"), Some(&json!({ "total": parts.len() })))
    }

    /// Picks up what waits for this PC into the file at `path`. Only chats that `known` accepts are taken, a
    /// piece is deleted on the server only after it is written here. Returns how many messages were new.
    pub fn history_take(&self, ask: &Ask, path: &Path, known: impl Fn(&str) -> bool, mut progress: impl FnMut(usize, usize)) -> Result<usize> {
        let id = checked(&ask.id)?;
        if ask.parts.is_empty() {
            return Ok(0);
        }
        let mut kept = Kept::load(path, self)?;
        let others = self.other_devices()?;
        let total = (ask.total as usize).max(ask.parts.len());
        let mut done = total - ask.parts.len();
        let mut added = 0;
        for &seq in &ask.parts {
            progress(done, total);
            let p: Part = self.fetch("GET", &format!("/api/history/{id}/part/{seq}"))?;
            // only from an approved device of this account, and only for this very question
            let opened = others.iter().find(|d| d.id == p.from).and_then(|d| crypto::open(&p.blob, self.key(), &d.public_key).ok());
            if let Some(b) = opened.and_then(|plain| serde_json::from_slice::<Box_>(&plain).ok()).filter(|b| b.ask == ask.id) {
                for c in b.chats {
                    let Some(conv) = text(&c, "conv").filter(|c| known(c)) else { continue };
                    let msgs = c.get("msgs").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
                    let list = kept.chats.entry(conv.to_string()).or_default();
                    added += import_into(list, msgs, self.user_id());
                }
                kept.save(path, self)?;
            }
            self.send("DELETE", &format!("/api/history/{id}/part/{seq}"), None)?;
            done += 1;
        }
        Ok(added)
    }
}

/// What this device decided and saw about transfers; the caller keeps it (a new link starts afresh).
#[derive(Default, Deserialize, Serialize)]
pub struct Notes {
    pub device: String,
    /// question id -> the key that was said yes to: after a restart it goes on by itself
    pub yes: BTreeMap<String, String>,
    pub no: Vec<String>,
    pub sent: Vec<String>,
    /// the card was put away
    pub off: bool,
    /// the history arrived here once
    pub done: bool,
    pub count: usize,
    pub got: Option<usize>,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Own {
    pub state: String,
    /// this device's own code: the other one shows it with its question
    pub code: String,
}

#[derive(Serialize, Deserialize, Debug)]
pub struct Question {
    pub id: String,
    pub device: String,
    pub label: String,
    pub code: String,
}

/// What a friends page shows about it.
#[derive(Serialize, Deserialize, Debug, Default)]
pub struct View {
    /// this device is new, others have older messages, and nobody has asked yet
    pub offer: bool,
    /// this device's own request
    pub own: Option<Own>,
    /// another device of the account wants the history
    pub question: Option<Question>,
    /// how many messages have just arrived
    pub got: Option<usize>,
}

pub fn too_old() -> i64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    now - DAYS * 86_400_000
}

impl Client {
    /// The chats a transfer may carry: friends and, unless the parents closed them, groups.
    fn transfer_chats(&self) -> Result<Vec<String>> {
        let mut all: Vec<String> = self.friends()?.friends.into_iter().map(|f| f.user.id).collect();
        if !self.lock_state().map(|l| l.managed && l.groups).unwrap_or(false) {
            all.extend(self.groups()?.into_iter().map(|g| g.id));
        }
        Ok(all)
    }

    /// Everything this device has of these chats, in the website's form.
    pub fn transfer_collect(&self, path: &Path, chats: &[String]) -> Result<Vec<Chat>> {
        let kept = Kept::load(path, self)?;
        let old_enough = too_old();
        let mut out = Vec::new();
        for conv in chats {
            let (list, delivered) = self.history_marked(conv)?;
            let mut msgs = from_server(&list, &delivered, old_enough);
            if let Some(old) = kept.chats.get(conv) {
                let old: Vec<Value> = old.iter().filter(|m| at(m) > old_enough).cloned().collect();
                import_into(&mut msgs, &old, self.user_id());
            }
            if !msgs.is_empty() {
                out.push(Chat { conv: conv.clone(), msgs });
            }
        }
        Ok(out)
    }

    /// Looks what waits, for this device and for the others, and does it. `save` is called whenever the notes
    /// have changed; `progress("send" | "take", done, total)` while pieces move.
    pub fn transfer_step(&self, n: &mut Notes, path: &Path, save: &mut dyn FnMut(&Notes), progress: &mut dyn FnMut(&str, usize, usize)) -> Result<View> {
        let me = self.device_id().to_string();
        if n.device != me {
            *n = Notes { device: me.clone(), ..Notes::default() };
        }
        let chats = self.transfer_chats()?;
        let mut view = View::default();
        let mut asks = self.history_asks()?;
        if let Some(own) = asks.iter().find(|a| a.device == me && !a.parts.is_empty() && (a.state == "sending" || a.state == "sent")) {
            n.count += self.history_take(own, path, |c| chats.iter().any(|k| k == c), |d, t| progress("take", d, t))?;
            save(n);
            asks = self.history_asks()?;
        }
        if let Some(own) = asks.iter().find(|a| a.device == me) {
            if own.state == "sent" && own.parts.is_empty() {
                n.got = Some(n.count);
                n.count = 0;
                n.done = true;
                save(n);
                self.history_cancel(&own.id)?;
            } else if !n.off {
                view.own = Some(Own { state: own.state.clone(), code: self.short_check()? });
            }
        }
        view.got = n.got;

        let others = self.other_devices()?;
        for a in asks.iter().filter(|a| a.device != me) {
            let Some(target) = others.iter().find(|d| d.id == a.device) else { continue };
            // a yes that was cut off goes on by itself
            let cut = (a.state == "sending" && a.from == me) || (a.state == "open" && !n.sent.contains(&a.id));
            if n.yes.get(&a.id) == Some(&target.public_key) && cut {
                progress("send", 0, 0);
                let all = self.transfer_collect(path, &chats)?;
                self.history_send(&a.id, &a.device, &all, |d, t| progress("send", d, t))?;
                n.sent.push(a.id.clone());
                save(n);
                continue;
            }
            let open = a.state == "open" || (a.state == "denied" && a.from != me);
            if open && !n.no.contains(&a.id) && view.question.is_none() && !chats.is_empty() {
                let code = crypto::short_check(&target.public_key)?;
                view.question = Some(Question { id: a.id.clone(), device: target.id.clone(), label: target.label.clone(), code });
            }
        }
        view.offer = view.own.is_none() && view.got.is_none() && !n.off && !n.done && !chats.is_empty() && self.newer_than_others().unwrap_or(false);
        Ok(view)
    }

    /// Yes or no to another device. A yes counts for exactly the key whose code was on screen.
    pub fn transfer_answer(&self, n: &mut Notes, id: &str, code: &str, yes: bool) -> Result<()> {
        let me = self.device_id().to_string();
        if n.device != me {
            *n = Notes { device: me, ..Notes::default() };
        }
        let asks = self.history_asks()?;
        let Some(a) = asks.iter().find(|a| a.id == id) else { return Ok(()) };
        if yes {
            let others = self.other_devices()?;
            let target = others.iter().find(|d| d.id == a.device).ok_or(Error::Protocol)?;
            if crypto::short_check(&target.public_key)? != code {
                return Err(Error::Protocol);
            }
            n.yes.insert(a.id.clone(), target.public_key.clone());
            n.sent.retain(|s| s != id);
        } else {
            n.no.push(a.id.clone());
            if a.state == "open" {
                let _ = self.history_deny(&a.id);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(id: &str, from: &str, at: i64, words: &str) -> Value {
        json!({ "id": id, "from": from, "at": at, "text": words })
    }

    #[test]
    fn nothing_twice_and_taken_back_stays_so() {
        let mut list = vec![json!({ "id": "a", "from": "u1", "at": 1, "text": "", "gone": true })];
        let n = import_into(&mut list, &[m("a", "u1", 1, "back?"), m("b", "u2", 2, "hi"), m("b", "u2", 2, "hi"), json!({ "id": "" })], "u1");
        assert_eq!((n, list.len()), (1, 2));
        assert_eq!(list[0]["text"], "");
        assert_eq!((list[1]["mine"].clone(), list[1]["old"].clone()), (json!(false), json!(true)));
        let mut list = vec![m("b", "u2", 2, "hi")];
        import_into(&mut list, &[json!({ "id": "b", "from": "u2", "at": 2, "text": "", "gone": true })], "u1");
        assert_eq!(list[0]["gone"], true);
    }

    #[test]
    fn pieces_keep_order_and_size() {
        let chats: Vec<Chat> = (0..3).map(|c| Chat { conv: format!("c{c}"), msgs: (0..40).map(|i| m(&format!("{c}-{i}"), "u", i, &"x".repeat(200))).collect() }).collect();
        let parts = pieces(&chats, 4000);
        assert!(parts.len() > 3);
        assert!(parts.iter().all(|p| p.iter().flat_map(|c| &c.msgs).map(size).sum::<usize>() < 4000));
        let ids: Vec<Value> = parts.iter().flatten().flat_map(|c| c.msgs.iter().map(|x| x["id"].clone())).collect();
        let all: Vec<Value> = chats.iter().flat_map(|c| c.msgs.iter().map(|x| x["id"].clone())).collect();
        assert_eq!(ids, all);
    }
}
