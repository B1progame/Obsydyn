//! The devices seen so far, per person (the website has the same rules in web/src/lib/trust.ts).
//! A device the server adds must never be sealed to without a word.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// Where the app keeps the book (one text per profile). No keys in it, only public ones.
pub trait TrustStore: Send + Sync {
    fn load(&self) -> Option<String>;
    fn save(&self, book: &str);
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Known {
    /// The public keys of the last look.
    pub pubs: Vec<String>,
    /// Keys that appeared since the person last looked.
    pub fresh: Vec<String>,
    /// The safety number was compared.
    pub checked: bool,
    /// Compared before and changed since: ask before the next message is sealed.
    pub held: bool,
}

/// account -> person -> what is known
pub type Book = BTreeMap<String, BTreeMap<String, Known>>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mark {
    /// The line was read.
    Seen,
    /// The safety numbers were compared and match.
    Compared,
    /// Send although it changed: no longer compared, the line stays.
    SendAnyway,
}

/// Takes in the current list. The first sight is silent. `mine` is this PC's own key, never news.
pub fn see(people: &mut BTreeMap<String, Known>, person: &str, pubs: &[String], mine: &str) {
    if pubs.is_empty() {
        return;
    }
    let Some(k) = people.get_mut(person) else {
        people.insert(person.into(), Known { pubs: pubs.to_vec(), ..Default::default() });
        return;
    };
    let added: Vec<String> = pubs.iter().filter(|p| !k.pubs.contains(p) && *p != mine).cloned().collect();
    if !added.is_empty() && k.checked {
        k.held = true;
    }
    k.pubs = pubs.to_vec();
    k.fresh.extend(added);
    k.fresh.retain(|p| pubs.contains(p) && p != mine);
    k.fresh.dedup();
    if k.fresh.is_empty() {
        k.held = false;
    }
}

pub fn mark(people: &mut BTreeMap<String, Known>, person: &str, what: Mark) {
    let Some(k) = people.get_mut(person) else { return };
    match what {
        Mark::Seen if !k.held => k.fresh.clear(),
        Mark::Seen => {}
        Mark::Compared => *k = Known { pubs: std::mem::take(&mut k.pubs), fresh: Vec::new(), checked: true, held: false },
        Mark::SendAnyway => (k.checked, k.held) = (false, false),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn first_sight_is_silent_and_a_compared_person_holds_the_next_message() {
        let mut b = BTreeMap::new();
        see(&mut b, "anna", &[], "");
        see(&mut b, "anna", &keys(&["a", "b"]), "");
        see(&mut b, "anna", &keys(&["b"]), "");
        assert!(b["anna"].fresh.is_empty());
        see(&mut b, "anna", &keys(&["b", "c"]), "");
        assert_eq!((b["anna"].fresh.clone(), b["anna"].held), (keys(&["c"]), false));
        mark(&mut b, "anna", Mark::Compared);
        see(&mut b, "anna", &keys(&["b", "c", "evil"]), "");
        mark(&mut b, "anna", Mark::Seen); // closing the line lets nothing through
        assert!(b["anna"].held);
        mark(&mut b, "anna", Mark::SendAnyway);
        assert_eq!((b["anna"].held, b["anna"].checked, b["anna"].fresh.len()), (false, false, 1));
        // this PC's own new key is not news
        see(&mut b, "me", &keys(&["old"]), "new");
        see(&mut b, "me", &keys(&["old", "new"]), "new");
        assert!(b["me"].fresh.is_empty());
    }
}
