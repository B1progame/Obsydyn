//! Whose are the platform accounts on this PC (Steam, Epic, Xbox, ...)? An account is not a player:
//! its play time and achievements belong to one Obsydyn profile only, or to nobody.
//!
//! Setting `accounts_owner`: a profile id, "none", or empty (the first profile, whose history it was
//! before there were several). Other players only get what happened while they played themselves.

use crate::{err, App, Shared};
use obsydyn_core::{ProfileId, ProfileKind};
use serde::Serialize;

#[derive(Serialize)]
pub struct AccountData {
    /// the platform accounts count for this player
    pub mine: bool,
    /// this player's own plays, and those of the others (no names): game, from, to (Unix seconds)
    pub own: Vec<(String, i64, i64)>,
    pub others: Vec<(String, i64, i64)>,
}

fn full_profiles(a: &App) -> Vec<i64> {
    let mut v: Vec<i64> = a.store.list_profiles().unwrap_or_default().into_iter()
        .filter(|p| !matches!(p.kind, ProfileKind::Guest { .. })).filter_map(|p| p.id.map(|i| i.0)).collect();
    v.sort();
    v
}

pub fn owner(a: &App) -> Option<i64> {
    let all = full_profiles(a);
    match a.store.get_setting(None, "accounts_owner").ok().flatten().unwrap_or_default().as_str() {
        "none" => None,
        s => s.parse().ok().filter(|i| all.contains(i)).or_else(|| all.first().copied()),
    }
}

fn spans(a: &App, profile: i64) -> Vec<(String, i64, i64)> {
    a.store.plays_detail(&ProfileId(profile)).unwrap_or_default().into_iter()
        .map(|p| { let from = if p.started > 0 { p.started } else { p.at - p.secs as i64 }; (p.game, from, p.at.max(from + p.secs as i64)) }).collect()
}

pub fn data(a: &App, profile: i64) -> AccountData {
    let ids: Vec<i64> = a.store.list_profiles().unwrap_or_default().into_iter().filter_map(|p| p.id.map(|i| i.0)).collect();
    AccountData { mine: owner(a) == Some(profile), own: spans(a, profile), others: ids.into_iter().filter(|i| *i != profile).flat_map(|i| spans(a, i)).collect() }
}

#[tauri::command(async)]
pub fn account_data(app: Shared, profile: i64) -> Result<AccountData, String> {
    let a = app.lock().map_err(err)?;
    if !crate::familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    Ok(data(&a, profile))
}

/// "The accounts on this PC are mine" (or not any more).
#[tauri::command(async)]
pub fn account_owner_set(app: Shared, profile: i64, on: bool) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    if !crate::familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    let v = if on { profile.to_string() } else { "none".to_string() };
    a.store.set_setting(None, "accounts_owner", &v).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    use obsydyn_core::{GameId, Profile};

    #[test]
    fn platform_accounts_belong_to_one_player_and_plays_stay_apart() {
        let a = App { store: obsydyn_core::store::Store::open_memory().unwrap(), runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        let one = a.store.add_profile(&Profile::full("Mia")).unwrap().0;
        let two = a.store.add_profile(&Profile::full("Jürgen")).unwrap().0;
        let g = GameId("native:x".into());
        a.store.record_play(&ProfileId(one), &g, 600).unwrap();
        a.store.record_play(&ProfileId(two), &g, 60).unwrap();
        a.store.record_play(&ProfileId(two), &g, 60).unwrap();
        assert_eq!(a.store.play_time(&ProfileId(one), &g).unwrap(), 600);
        assert_eq!(a.store.play_time(&ProfileId(two), &g).unwrap(), 120);
        let (x, y) = (data(&a, one), data(&a, two));
        assert!(x.mine && !y.mine);
        assert_eq!((x.own.len(), x.others.len(), y.own.len(), y.others.len()), (1, 2, 2, 1));
        a.store.set_setting(None, "accounts_owner", &two.to_string()).unwrap();
        assert!(!data(&a, one).mine && data(&a, two).mine);
        a.store.set_setting(None, "accounts_owner", "none").unwrap();
        assert!(!data(&a, one).mine && !data(&a, two).mine);
        // a removed owner: back to the first profile
        a.store.set_setting(None, "accounts_owner", "999").unwrap();
        assert!(data(&a, one).mine);
    }
}
