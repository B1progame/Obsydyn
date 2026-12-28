//! Accounts: who is an adult, a child or a guest, who is parent of which child, who is the PC admin, and
//! what each of them may see and change. Pure rules plus the one-time migration from the old single parent.
//!
//! Stored in the settings table, so no schema change: `child` ("true", per profile, as before), `parents`
//! (per child, "3,5"), `pc_admin` (global, a profile id) and `acct_v` (global, migration done).
//! Obsydyn keeps no password: the only secret is the salted PIN hash of a profile, as before.

use crate::{ProfileId, ProfileKind, Result};
use crate::store::Store;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role { Adult, Child, Guest }

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Acct { pub id: i64, pub guest: bool, pub child: bool, pub parents: Vec<i64>, pub pin: bool,
    /// The PIN was lost in a restore: nothing opens the profile until an adult sets a new one (`pin` is false).
    pub locked: bool }

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Accounts { pub list: Vec<Acct>, stored_admin: Option<i64> }

pub fn parse_ids(s: &str) -> Vec<i64> {
    let mut out = Vec::new();
    for x in s.split(',').filter_map(|x| x.trim().parse::<i64>().ok()) { if !out.contains(&x) { out.push(x) } }
    out
}
pub fn join_ids(v: &[i64]) -> String { v.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",") }

/// Whether a profile may be removed, and whose PIN it needs.
#[derive(Debug, Clone, PartialEq)]
pub enum Removal {
    /// Not allowed: "missing", "last" (the only profile), "adult" (the last adult) or "child" (an adult has to do it).
    Refused(&'static str),
    Free,
    /// One of these profiles' PIN.
    Pin(Vec<i64>),
}

impl Accounts {
    /// May the signed-in profile (`actor`) remove `target`?
    pub fn removal(&self, actor: Option<i64>, target: i64) -> Removal {
        let Some(t) = self.get(target) else { return Removal::Refused("missing") };
        if self.list.len() <= 1 { return Removal::Refused("last") }
        let role = self.role(target);
        if role == Some(Role::Adult) && self.adults().count() <= 1 { return Removal::Refused("adult") }
        if t.locked {
            let ids = self.pin_adults();
            return if ids.is_empty() { Removal::Refused("locked") } else { Removal::Pin(ids) };
        }
        let by_child = actor.is_some_and(|a| self.is_child(a));
        let with_pin = |v: Vec<i64>| -> Vec<i64> { v.into_iter().filter(|i| self.get(*i).is_some_and(|x| x.pin)).collect() };
        // a child (itself or acting on anyone) needs an adult's PIN; an adult's own PIN always counts
        let mut ids = match role {
            Some(Role::Child) => with_pin(self.approvers(Some(target))),
            _ if t.pin => vec![target],
            _ => Vec::new(),
        };
        if role == Some(Role::Guest) { for a in with_pin(self.admin().into_iter().collect()) { if !ids.contains(&a) { ids.push(a) } } }
        if by_child && role != Some(Role::Child) && !t.pin { ids = with_pin(self.admin().into_iter().collect()) }
        if !ids.is_empty() { return Removal::Pin(ids) }
        if by_child { return Removal::Refused("child") }
        if t.pin { return Removal::Pin(vec![target]) }
        Removal::Free
    }

    pub fn new(list: Vec<Acct>, admin: Option<i64>) -> Accounts { Accounts { list, stored_admin: admin } }

    pub fn get(&self, id: i64) -> Option<&Acct> { self.list.iter().find(|a| a.id == id) }
    pub fn role(&self, id: i64) -> Option<Role> {
        self.get(id).map(|a| if a.guest { Role::Guest } else if a.child { Role::Child } else { Role::Adult })
    }
    pub fn is_adult(&self, id: i64) -> bool { self.role(id) == Some(Role::Adult) }
    pub fn is_child(&self, id: i64) -> bool { self.role(id) == Some(Role::Child) }
    /// Every adult with a PIN that works.
    pub fn pin_adults(&self) -> Vec<i64> { self.adults().filter(|a| a.pin).map(|a| a.id).collect() }
    fn adults(&self) -> impl Iterator<Item = &Acct> { self.list.iter().filter(|a| !a.guest && !a.child) }

    /// The PC admin: the chosen adult, else the first adult with a PIN, else the first adult.
    pub fn admin(&self) -> Option<i64> {
        self.stored_admin.filter(|a| self.is_adult(*a))
            .or_else(|| self.adults().find(|a| a.pin).map(|a| a.id))
            .or_else(|| self.adults().next().map(|a| a.id))
    }
    pub fn is_admin(&self, id: i64) -> bool { self.admin() == Some(id) }

    /// The adults a child lists as parents (unknown, child and self entries dropped).
    pub fn parents_of(&self, child: i64) -> Vec<i64> {
        self.get(child).map(|c| c.parents.iter().copied().filter(|p| *p != child && self.is_adult(*p)).collect()).unwrap_or_default()
    }
    pub fn children_of(&self, parent: i64) -> Vec<i64> {
        self.list.iter().filter(|c| c.child && !c.guest && self.parents_of(c.id).contains(&parent)).map(|c| c.id).collect()
    }
    pub fn is_parent(&self, id: i64) -> bool { !self.children_of(id).is_empty() }

    /// Whose PIN may approve a change. A child: the parents, and the admin only when it has none.
    /// An adult: only the adult. A guest: the admin. No profile (console-wide): the admin and every parent.
    pub fn approvers(&self, target: Option<i64>) -> Vec<i64> {
        match target.and_then(|t| self.role(t).map(|r| (t, r))) {
            Some((t, Role::Child)) => { let p = self.parents_of(t); if p.is_empty() { self.admin().into_iter().collect() } else { p } }
            Some((t, Role::Adult)) => vec![t],
            Some((_, Role::Guest)) => self.admin().into_iter().collect(),
            None => {
                let mut v: Vec<i64> = self.admin().into_iter().collect();
                for a in self.adults() { if self.is_parent(a.id) && !v.contains(&a.id) { v.push(a.id) } }
                v
            }
        }
    }

    /// May this profile manage (limits, codes, approvals) this child?
    pub fn can_manage(&self, actor: i64, child: i64) -> bool { self.is_child(child) && self.approvers(Some(child)).contains(&actor) }
    /// May this profile see the private data (stats, library, trophies, Wrapped) of the target? Adults only
    /// see their own; a parent sees the children they are parent of; guests have nothing private.
    pub fn can_read(&self, actor: i64, target: i64) -> bool {
        actor == target || self.role(target) != Some(Role::Adult) && (self.role(target) == Some(Role::Guest) || self.can_manage(actor, target))
    }
    /// Obsydyn settings, updates, extras.
    pub fn can_admin(&self, actor: i64) -> bool { self.is_admin(actor) }

    /// Checks a parent list before it is stored: adults only, not the child itself.
    pub fn valid_parents(&self, child: i64, parents: &[i64]) -> bool { parents.iter().all(|p| *p != child && self.is_adult(*p)) }
}

impl Store {
    pub fn accounts(&self) -> Result<Accounts> {
        let mut list = Vec::new();
        for p in self.list_profiles()? {
            let Some(id) = p.id else { continue };
            let s = self.all_settings(Some(&id))?;
            let guest = matches!(p.kind, ProfileKind::Guest { .. });
            list.push(Acct { id: id.0, guest, child: !guest && s.get("child").map(String::as_str) == Some("true"), parents: parse_ids(s.get("parents").map(String::as_str).unwrap_or("")), pin: p.pin.as_deref() == Some(crate::family::PIN_MARK), locked: p.pin.as_deref() == Some(crate::family::PIN_LOCKED) });
        }
        let admin = self.get_setting(None, "pc_admin")?.and_then(|s| s.trim().parse::<i64>().ok());
        Ok(Accounts::new(list, admin))
    }

    /// Beta 28: the old single parent (`family_manager`, else the first adult with a PIN) becomes PC admin and
    /// parent of every child that has no parents yet. Runs once; returns whether it changed anything.
    pub fn migrate_accounts(&self) -> Result<bool> {
        if self.get_setting(None, "acct_v")?.as_deref() == Some("1") { return Ok(false) }
        let acc = self.accounts()?;
        let legacy = self.get_setting(None, "family_manager")?.and_then(|s| s.trim().parse::<i64>().ok()).filter(|m| acc.is_adult(*m));
        let manager = legacy.or_else(|| acc.admin());
        let mut changed = false;
        if let Some(m) = manager {
            if self.get_setting(None, "pc_admin")?.is_none_or(|s| s.trim().is_empty()) { self.set_setting(None, "pc_admin", &m.to_string())?; changed = true }
            for c in acc.list.iter().filter(|c| c.child && !c.guest && acc.parents_of(c.id).is_empty()) {
                self.set_setting(Some(&ProfileId(c.id)), "parents", &m.to_string())?; changed = true;
            }
        }
        self.set_setting(None, "acct_v", "1")?;
        Ok(changed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Profile;

    fn add(s: &Store, name: &str, pin: bool) -> i64 {
        let id = s.add_profile(&Profile::full(name)).unwrap();
        if pin { s.set_profile_pin(&id, "1234").unwrap() }
        id.0
    }
    fn kid(s: &Store, id: i64) { s.set_setting(Some(&ProfileId(id)), "child", "true").unwrap() }

    #[test]
    fn removing_a_profile_follows_the_rules() {
        let (s, ada, bo, cy, di) = family();
        let a = s.accounts().unwrap();
        assert_eq!(a.removal(Some(ada), bo), Removal::Pin(vec![bo]), "an adult with a PIN: only that PIN");
        assert_eq!(a.removal(Some(cy), bo), Removal::Pin(vec![bo]));
        assert_eq!(a.removal(Some(cy), di), Removal::Pin(vec![ada, bo]), "a child needs a parent");
        assert_eq!(a.removal(Some(cy), cy), Removal::Pin(vec![ada]));
        assert_eq!(a.removal(Some(ada), 999), Removal::Refused("missing"));
        let _ = (cy, di);
        let s = Store::open_memory().unwrap();
        let one = add(&s, "One", false);
        assert_eq!(s.accounts().unwrap().removal(Some(one), one), Removal::Refused("last"));
        let k = add(&s, "Kid", false); kid(&s, k);
        let a = s.accounts().unwrap();
        assert_eq!(a.removal(Some(one), one), Removal::Refused("adult"));
        assert_eq!(a.removal(Some(k), k), Removal::Refused("child"), "no PIN anywhere: a child cannot");
        assert_eq!(a.removal(Some(one), k), Removal::Free);
    }

    #[test]
    fn removing_a_profile_takes_its_data_and_references() {
        let (s, ada, bo, cy, di) = family();
        s.set_setting(None, &format!("pcolor:{ada}"), "#fff").unwrap();
        s.set_setting(None, &format!("avatar:{ada}"), "a001").unwrap();
        s.set_setting(None, &format!("avatar:{bo}"), "a002").unwrap();
        s.delete_profile(&ProfileId(ada)).unwrap();
        assert_eq!(s.get_setting(None, &format!("pcolor:{ada}")).unwrap(), None);
        assert_eq!(s.get_setting(None, &format!("avatar:{ada}")).unwrap(), None);
        assert!(s.get_setting(None, &format!("avatar:{bo}")).unwrap().is_some());
        assert_eq!(s.get_setting(None, "pc_admin").unwrap(), None);
        assert_eq!(s.get_setting(Some(&ProfileId(di)), "parents").unwrap().as_deref(), Some(bo.to_string().as_str()));
        assert_eq!(s.accounts().unwrap().parents_of(cy), Vec::<i64>::new());
        assert!(add(&s, "New", false) > di, "an id is never used again");
    }

    /// Two adults (Ada = admin, Bo) and two children: Cy (parent Ada), Di (parents Ada and Bo).
    fn family() -> (Store, i64, i64, i64, i64) {
        let s = Store::open_memory().unwrap();
        let (ada, bo, cy, di) = (add(&s, "Ada", true), add(&s, "Bo", true), add(&s, "Cy", false), add(&s, "Di", false));
        kid(&s, cy); kid(&s, di);
        s.set_setting(Some(&ProfileId(cy)), "parents", &ada.to_string()).unwrap();
        s.set_setting(Some(&ProfileId(di)), "parents", &format!("{ada},{bo}")).unwrap();
        s.set_setting(None, "pc_admin", &ada.to_string()).unwrap();
        (s, ada, bo, cy, di)
    }

    #[test]
    fn roles_are_adult_child_and_guest() {
        let (s, ada, _bo, cy, _di) = family();
        let g = s.add_profile(&Profile::guest("G")).unwrap().0;
        let a = s.accounts().unwrap();
        assert_eq!((a.role(ada), a.role(cy), a.role(g)), (Some(Role::Adult), Some(Role::Child), Some(Role::Guest)));
        assert!(a.is_adult(ada) && !a.is_adult(cy) && !a.is_adult(g));
    }

    #[test]
    fn a_parent_manages_only_their_own_children() {
        let (s, ada, bo, cy, di) = family();
        let a = s.accounts().unwrap();
        assert!(a.can_manage(ada, cy) && a.can_manage(ada, di));
        assert!(a.can_manage(bo, di));
        assert!(!a.can_manage(bo, cy), "Bo is not a parent of Cy");
        assert!(!a.can_manage(cy, di) && !a.can_manage(ada, ada));
        assert_eq!(a.children_of(bo), vec![di]);
        assert_eq!(a.approvers(Some(cy)), vec![ada]);
        assert_eq!(a.approvers(Some(di)), vec![ada, bo]);
    }

    #[test]
    fn an_adult_cannot_read_another_adults_data_not_even_the_admin() {
        let (s, ada, bo, cy, di) = family();
        let a = s.accounts().unwrap();
        assert!(a.is_admin(ada) && !a.is_admin(bo));
        assert!(!a.can_read(ada, bo) && !a.can_read(bo, ada), "the admin sees no other adult's stats");
        assert!(a.can_read(ada, ada) && a.can_read(bo, bo));
        assert!(a.can_read(ada, cy) && !a.can_read(bo, cy), "only parents read a child's report");
        assert!(a.can_read(bo, di));
        assert!(!a.can_read(cy, di) && !a.can_read(cy, ada));
        assert_eq!(a.approvers(Some(bo)), vec![bo], "only Bo's own PIN approves Bo's changes");
    }

    #[test]
    fn admin_rights_belong_to_one_adult_and_fall_back() {
        let (s, ada, bo, cy, _di) = family();
        let a = s.accounts().unwrap();
        assert!(a.can_admin(ada) && !a.can_admin(bo) && !a.can_admin(cy));
        // a child can never be admin; the choice falls back to the first adult with a PIN
        s.set_setting(None, "pc_admin", &cy.to_string()).unwrap();
        assert_eq!(s.accounts().unwrap().admin(), Some(ada));
        s.delete_profile(&ProfileId(ada)).unwrap();
        assert_eq!(s.accounts().unwrap().admin(), Some(bo));
    }

    #[test]
    fn a_child_without_parents_is_managed_by_the_admin() {
        let (s, ada, bo, _cy, di) = family();
        let e = add(&s, "Ed", false); kid(&s, e);
        let a = s.accounts().unwrap();
        assert!(a.can_manage(ada, e) && !a.can_manage(bo, e));
        // a deleted parent leaves the other one
        s.delete_profile(&ProfileId(ada)).unwrap();
        let a = s.accounts().unwrap();
        assert_eq!(a.parents_of(di), vec![bo]);
    }

    #[test]
    fn parent_lists_only_take_adults() {
        let (s, ada, _bo, cy, di) = family();
        let a = s.accounts().unwrap();
        assert!(a.valid_parents(cy, &[ada]) && !a.valid_parents(cy, &[di]) && !a.valid_parents(cy, &[cy]) && !a.valid_parents(cy, &[999]));
        assert_eq!(parse_ids("3, 5,3,x"), vec![3, 5]);
        assert_eq!(join_ids(&[3, 5]), "3,5");
    }

    #[test]
    fn console_wide_actions_are_for_the_admin_and_parents() {
        let (s, ada, bo, _cy, _di) = family();
        let c = add(&s, "Cat", true);
        let a = s.accounts().unwrap();
        let v = a.approvers(None);
        assert!(v.contains(&ada) && v.contains(&bo) && !v.contains(&c), "an adult with no children and no admin role approves nothing console-wide");
    }

    #[test]
    fn migration_makes_the_old_parent_admin_and_parent_of_all_children() {
        let s = Store::open_memory().unwrap();
        let (a1, a2, c1, c2) = (add(&s, "Old parent", true), add(&s, "Other adult", true), add(&s, "Kid1", false), add(&s, "Kid2", false));
        kid(&s, c1); kid(&s, c2);
        s.set_setting(None, "family_manager", &a1.to_string()).unwrap();
        assert!(s.migrate_accounts().unwrap());
        let a = s.accounts().unwrap();
        assert_eq!(a.admin(), Some(a1));
        assert_eq!(a.parents_of(c1), vec![a1]);
        assert_eq!(a.parents_of(c2), vec![a1]);
        assert!(a.is_adult(a2) && a.parents_of(c1) != vec![a2], "existing adults stay adults");
        assert!(a.can_manage(a1, c1) && !a.can_manage(a2, c1));
        assert_eq!(s.get_setting(None, "family_manager").unwrap().as_deref(), Some(a1.to_string().as_str()), "old data stays");
        // runs once: a later change is not undone
        s.set_setting(Some(&ProfileId(c1)), "parents", &a2.to_string()).unwrap();
        assert!(!s.migrate_accounts().unwrap());
        assert_eq!(s.accounts().unwrap().parents_of(c1), vec![a2]);
    }

    #[test]
    fn migration_without_a_manager_picks_the_first_adult_with_a_pin_and_keeps_set_parents() {
        let s = Store::open_memory().unwrap();
        let (a1, a2, c1, c2) = (add(&s, "No pin", false), add(&s, "Pin", true), add(&s, "K1", false), add(&s, "K2", false));
        kid(&s, c1); kid(&s, c2);
        s.set_setting(Some(&ProfileId(c2)), "parents", &a1.to_string()).unwrap();
        s.migrate_accounts().unwrap();
        let a = s.accounts().unwrap();
        assert_eq!(a.admin(), Some(a2));
        assert_eq!(a.parents_of(c1), vec![a2]);
        assert_eq!(a.parents_of(c2), vec![a1], "parents that were set stay");
    }

    #[test]
    fn migration_with_only_adults_and_with_nothing_is_harmless() {
        let s = Store::open_memory().unwrap();
        assert!(!s.migrate_accounts().unwrap());
        let s = Store::open_memory().unwrap();
        let a1 = add(&s, "Solo", false);
        assert!(s.migrate_accounts().unwrap());
        assert_eq!(s.accounts().unwrap().admin(), Some(a1));
        assert_eq!(s.accounts().unwrap().list.len(), 1);
    }
}
