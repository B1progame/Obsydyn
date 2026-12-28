//! What the website can do beside sending messages: delivery marks, groups, reports and game nights. The same
//! server routes, and the same sealed boxes, as the website (`web/src/lib/plans.ts`, `plans.svelte.ts`).

use crate::client::{valid_id, Client};
use crate::model::Envelope;
use crate::{crypto, ChatMessage, Device, Error, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use zeroize::Zeroizing;

pub const GROUP_MEMBERS: usize = 8;
const REPORT_REASONS: [&str; 5] = ["insult", "threat", "contact", "content", "other"];
const PLAN_GAMES: usize = 3;

fn checked(id: &str) -> Result<&str> {
    if valid_id(id) { Ok(id) } else { Err(Error::BadMessage) }
}

#[derive(Deserialize)]
struct History {
    messages: Vec<Envelope>,
    #[serde(default)]
    delivered: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PlanText {
    pub title: String,
    pub games: Vec<String>,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Plan {
    pub id: String,
    pub owner: String,
    /// the friend or the group
    pub conv: String,
    pub group: bool,
    pub at: i64,
    /// user id to "yes", "maybe" or "no"
    pub answers: BTreeMap<String, String>,
    /// `None`: sealed for other devices of this account
    pub text: Option<PlanText>,
}

#[derive(Deserialize)]
struct RawPlans {
    plans: Vec<RawPlan>,
}
#[derive(Deserialize)]
struct RawPlan {
    id: String,
    owner: String,
    conv: String,
    group: Option<String>,
    at: i64,
    device: String,
    blob: Option<String>,
    #[serde(default)]
    answers: Vec<RawAnswer>,
}
#[derive(Deserialize)]
struct RawAnswer {
    user: String,
    device: String,
    blob: Option<String>,
}

/// As the website cuts a text: control and direction characters become one space, trimmed, at most `max`
/// UTF-16 units (never half a character).
fn clean(v: &str, max: usize) -> String {
    let odd = |c: char| matches!(c, '\u{0}'..='\u{1f}' | '\u{7f}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
    let mut one = String::new();
    let mut before = false;
    for c in v.chars() {
        if odd(c) {
            if !before { one.push(' '); }
            before = true;
        } else {
            one.push(c);
            before = false;
        }
    }
    let mut units = 0;
    one.trim().chars().take_while(|c| { units += c.len_utf16(); units <= max }).collect()
}

pub fn clean_plan(title: &str, games: &[String], note: &str) -> PlanText {
    PlanText { title: clean(title, 60), games: games.iter().map(|g| clean(g, 60)).filter(|g| !g.is_empty()).take(PLAN_GAMES).collect(), note: clean(note, 200) }
}

/// A chat between two has the same name on both sides; a group is its own id.
fn conv_key(me: &str, conv: &str, group: bool) -> String {
    if group { return conv.to_string() }
    let mut both = [me, conv];
    both.sort_unstable();
    both.join("~")
}

/// `None` unless this really is the plan of this writer, for this chat, at this time: the server cannot move it.
fn read_plan(o: &Value, by: &str, conv: &str, at: i64) -> Option<PlanText> {
    let ok = o["t"] == "plan" && o["v"] == 1 && o["by"] == by && o["conv"] == conv && o["at"].as_i64() == Some(at);
    let games: Vec<String> = o["games"].as_array().filter(|_| ok)?.iter().map(|g| g.as_str().unwrap_or_default().to_string()).collect();
    Some(clean_plan(o["title"].as_str().unwrap_or_default(), &games, o["note"].as_str().unwrap_or_default()))
}

fn read_answer(o: &Value, by: &str, plan: &str) -> Option<String> {
    if o["t"] != "plan-answer" || o["v"] != 1 || o["by"] != by || o["plan"] != plan { return None }
    o["answer"].as_str().filter(|a| matches!(*a, "yes" | "maybe" | "no")).map(str::to_string)
}

impl Client {
    /// History with the ids of one's own messages that have arrived on the other side.
    pub fn history_marked(&self, conv: &str) -> Result<(Vec<ChatMessage>, Vec<String>)> {
        let path = format!("/api/messages?conv={}&limit=100", checked(conv)?);
        let mut h: History = serde_json::from_value(self.request("GET", &path, None)?).map_err(|_| Error::Protocol)?;
        h.messages.iter_mut().for_each(|e| e.conv = conv.to_string());
        Ok((self.decrypt_all(&h.messages)?, h.delivered))
    }

    /// "These have reached me", so their writers see it.
    pub fn ack(&self, ids: &[String]) -> Result<()> {
        for some in ids.iter().filter(|i| valid_id(i)).cloned().collect::<Vec<_>>().chunks(100) {
            self.send("POST", "/api/messages/ack", Some(&json!({ "ids": some })))?;
        }
        Ok(())
    }

    pub fn create_group(&self, name: &str, members: &[String]) -> Result<String> {
        let name = clean(name, 40);
        if name.is_empty() || members.is_empty() || members.len() >= GROUP_MEMBERS || !members.iter().all(|m| valid_id(m)) {
            return Err(Error::BadMessage);
        }
        let r = self.request("POST", "/api/groups", Some(&json!({ "name": name, "members": members })))?;
        r["id"].as_str().filter(|i| valid_id(i)).map(str::to_string).ok_or(Error::Protocol)
    }

    /// Leaves a group; when its owner leaves, the server deletes it.
    pub fn leave_group(&self, id: &str) -> Result<()> {
        self.send("DELETE", &format!("/api/groups/{}", checked(id)?), None)
    }

    /// Everybody this account may report: friends, open requests and people from shared groups.
    pub fn report_people(&self) -> Result<Value> {
        self.request("GET", "/api/report/people", None)
    }

    /// `messages` is (time, mine, text) of exactly what the person ticked and saw on their own screen.
    pub fn report(&self, user: &str, reason: &str, note: &str, messages: &[(i64, bool, String)], to_parent: bool) -> Result<bool> {
        if !REPORT_REASONS.contains(&reason) || messages.len() > 20 || note.chars().count() > 500 { return Err(Error::BadMessage) }
        let list: Vec<Value> = messages.iter().filter(|m| !m.2.is_empty()).map(|(at, mine, text)| json!({ "at": at, "mine": mine, "text": text })).collect();
        let body = json!({ "userId": checked(user)?, "reason": reason, "note": note, "messages": list, "toParent": to_parent });
        Ok(self.request("POST", "/api/report", Some(&body))?["toParent"] == true)
    }

    fn devices_of(&self, conv: &str, group: bool, user: &str) -> Vec<Device> {
        if user == self.user_id() && !group {
            return self.own_devices().into_iter().filter(|d| d.1).map(|d| d.0).collect();
        }
        if group { self.member_devices(conv, user) } else { self.friend_device_list(user) }
    }

    fn unseal(&self, blob: Option<&str>, device: &str, devices: &[Device]) -> Option<Value> {
        let key = &devices.iter().find(|d| d.id == device)?.public_key;
        let plain = Zeroizing::new(crypto::open(blob?, self.key(), key).ok()?);
        serde_json::from_slice(&plain).ok()
    }

    pub fn plans(&self) -> Result<Vec<Plan>> {
        self.refresh()?;
        let raw: RawPlans = serde_json::from_value(self.request("GET", "/api/plans", None)?).map_err(|_| Error::Protocol)?;
        let me = self.user_id().to_string();
        Ok(raw.plans.into_iter().filter(|p| valid_id(&p.id) && valid_id(&p.conv) && valid_id(&p.owner)).map(|p| {
            let group = p.group.is_some();
            let of = |user: &str| self.devices_of(&p.conv, group, user);
            let text = self.unseal(p.blob.as_deref(), &p.device, &of(&p.owner)).and_then(|o| read_plan(&o, &p.owner, &conv_key(&me, &p.conv, group), p.at));
            let answers = p.answers.iter().filter_map(|a| {
                let o = self.unseal(a.blob.as_deref(), &a.device, &of(&a.user))?;
                Some((a.user.clone(), read_answer(&o, &a.user, &p.id)?))
            }).collect();
            Plan { id: p.id, owner: p.owner, conv: p.conv, group, at: p.at, answers, text }
        }).collect())
    }

    /// One sealed copy for every device of everybody in the chat, sent with `send`; once more when the
    /// server says the device list has changed.
    fn sealed_copies(&self, conv: &str, group: bool, payload: &Value, send: impl Fn(Vec<Value>) -> Result<()>) -> Result<()> {
        let plain = Zeroizing::new(serde_json::to_vec(payload).map_err(|_| Error::Protocol)?);
        let mut retried = false;
        loop {
            let mut copies = Vec::new();
            for d in self.targets(conv, group)? {
                copies.push(json!({ "device": d.id, "blob": crypto::seal(&plain, self.key(), &d.public_key)? }));
            }
            match send(copies) {
                Err(Error::Api { code, .. }) if code == "devices_changed" && !retried => {
                    retried = true;
                    self.refresh()?;
                }
                other => return other,
            }
        }
    }

    /// Creates a game night, or changes the one with `id`.
    pub fn save_plan(&self, conv: &str, group: bool, text: &PlanText, at: i64, id: Option<&str>) -> Result<()> {
        self.refresh()?;
        let me = self.user_id().to_string();
        let text = clean_plan(&text.title, &text.games, &text.note);
        let payload = json!({ "t": "plan", "v": 1, "by": me, "conv": conv_key(&me, conv, group), "at": at, "title": text.title, "games": text.games, "note": text.note });
        let id = id.map(checked).transpose()?;
        self.sealed_copies(conv, group, &payload, |copies| match id {
            Some(id) => self.send("PUT", &format!("/api/plans/{id}"), Some(&json!({ "at": at, "copies": copies }))),
            None => self.send("POST", "/api/plans", Some(&if group { json!({ "group": conv, "at": at, "copies": copies }) } else { json!({ "to": conv, "at": at, "copies": copies }) })),
        })
    }

    pub fn answer_plan(&self, id: &str, conv: &str, group: bool, answer: &str) -> Result<()> {
        if !matches!(answer, "yes" | "maybe" | "no") { return Err(Error::BadMessage) }
        self.refresh()?;
        let path = format!("/api/plans/{}/answer", checked(id)?);
        let payload = json!({ "t": "plan-answer", "v": 1, "by": self.user_id(), "plan": id, "answer": answer });
        self.sealed_copies(conv, group, &payload, |copies| self.send("POST", &path, Some(&json!({ "remind": answer != "no", "copies": copies }))))
    }

    pub fn cancel_plan(&self, id: &str) -> Result<()> {
        self.send("DELETE", &format!("/api/plans/{}", checked(id)?), None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_plan_is_cut_and_bound_like_on_the_website() {
        let p = clean_plan(" Fri\u{0}\u{1}day\u{202e} ", &["a".repeat(59) + "👋", String::new(), "b".into(), "c".into(), "d".into()], "n");
        assert_eq!(p.title, "Fri day");
        assert_eq!(p.games, vec!["a".repeat(59), "b".into(), "c".into()]);
        assert_eq!(conv_key("b", "a", false), "a~b");
        assert_eq!(conv_key("b", "g1", true), "g1");
        let o = json!({ "t": "plan", "v": 1, "by": "u1", "conv": "u1~u2", "at": 5, "title": "x", "games": ["g", 3], "note": "" });
        assert_eq!(read_plan(&o, "u1", "u1~u2", 5).unwrap().games, vec!["g".to_string()]);
        for (by, conv, at) in [("u2", "u1~u2", 5), ("u1", "u1~u3", 5), ("u1", "u1~u2", 6)] {
            assert_eq!(read_plan(&o, by, conv, at), None);
        }
        let a = json!({ "t": "plan-answer", "v": 1, "by": "u2", "plan": "p", "answer": "maybe" });
        assert_eq!(read_answer(&a, "u2", "p").as_deref(), Some("maybe"));
        assert_eq!(read_answer(&a, "u2", "other"), None);
    }
}
