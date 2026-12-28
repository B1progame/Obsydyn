//! "Use this account?": when Obsydyn Lite on this PC is signed in and this profile is not, the person can
//! choose that account. Obsydyn then does what it always does (its own key, its own code, its own device
//! entry); Lite only confirms the code after asking there too. A child of onlinex.rs.

use super::*;
use obsydyn_online::local::{self, LocalError, LiteOffer};

/// The account the person chose, between showing the code and Lite's answer.
static CHOSEN: Mutex<Option<String>> = Mutex::new(None);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiteFound {
    id: String,
    username: String,
    name: String,
    picture: Option<String>,
    server: String,
    /// "same", "none" (none set here yet) or "other"
    matches: &'static str,
    /// The person said "not now" to this account before.
    later: bool,
}

fn matches(mine: Option<&Server>, theirs: &str) -> &'static str {
    match mine {
        None => "none",
        Some(s) if s.origin() == theirs => "same",
        Some(_) => "other",
    }
}

fn word(e: LocalError) -> String {
    match e {
        LocalError::Unreachable => "litegone".into(),
        LocalError::Nobody => "litenobody".into(),
        LocalError::Said(w) => format!("lite{w}"),
    }
}

/// Lite's account for this profile, or an error word. `None`: this profile is signed in already.
#[tauri::command(async)]
pub fn online_lite_find(app: AppHandle) -> Result<Option<LiteFound>, String> {
    let w = who(&app)?;
    if w.marked { return Ok(None) }
    let offer = local::who().map_err(word)?;
    let later = {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        matches!(profile_setting(&a, w.rules.profile, "online_lite_later"), Some(s) if s == "*" || s == offer.account.id)
    };
    let matches = matches(w.server.as_ref(), &offer.server);
    let a = offer.account;
    Ok(Some(LiteFound { id: a.id, username: a.username, name: a.name, picture: a.picture, server: offer.server, matches, later }))
}

/// "Not now": not offered by itself again for this profile and account.
#[tauri::command(async)]
pub fn online_lite_later(app: AppHandle, user: String) -> Result<(), String> {
    let w = who(&app)?;
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_lite_later", &user).map_err(|e| e.to_string())
}

/// Is Lite's answer still what the person chose?
fn still(offer: &LiteOffer, user: &str, server: &str) -> Result<(), String> {
    if offer.account.id != user || offer.server != server { return Err("litechanged".into()) }
    Ok(())
}

/// Makes this program's own link code for the chosen account and returns it (Lite will show the same).
/// A child or guest needs a parent's PIN, exactly as for the code on the website.
#[tauri::command(async)]
pub fn online_lite_start(app: AppHandle, user: String, server: String, pin: Option<String>) -> Result<String, String> {
    let w = who(&app)?;
    {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        parent_yes(&a, w.rules, pin.as_deref())?;
    }
    still(&local::who().map_err(word)?, &user, &server)?;
    match matches(w.server.as_ref(), &server) {
        "other" => return Err("liteserver".into()),
        // the address was on the sheet the person said yes to; it is checked like a typed one
        "none" => { online_server_set(app.clone(), server.clone(), pin.clone())?; }
        _ => {}
    }
    let offer = online_link_start(app, pin)?;
    *lock(&CHOSEN) = Some(user);
    Ok(offer.user_code)
}

/// Lite asks the person and confirms the code; then this program collects its sign-in.
#[tauri::command(async)]
pub fn online_lite_approve(app: AppHandle) -> Result<(), String> {
    let done = approve_and_collect(&app);
    if done.is_err() { online_link_cancel(app); }
    done
}

fn approve_and_collect(app: &AppHandle) -> Result<(), String> {
    let user = lock(&CHOSEN).take().ok_or("litefailed")?;
    let w = who(app)?;
    let server = w.server.as_ref().ok_or("unavailable")?.origin();
    let code = match lock(&app.state::<Online>().pending).as_ref() {
        Some((p, link)) if *p == w.rules.profile => link.user_code.clone(),
        _ => return Err("litechanged".into()),
    };
    let offer = local::who().map_err(word)?;
    still(&offer, &user, &server)?;
    local::approve(&offer, &code).map_err(word)?;
    for _ in 0..10 {
        match online_link_poll(app.clone())?.as_str() {
            "pending" => std::thread::sleep(Duration::from_secs(1)),
            "linked" => {
                let got = lock(&app.state::<Online>().client).as_ref().and_then(|(_, c)| c.as_ref().map(|c| c.user_id().to_string()));
                // somebody else than chosen: not kept
                if got.as_deref() != Some(user.as_str()) {
                    online_unlink(app.clone())?;
                    return Err("litechanged".into());
                }
                return Ok(());
            }
            _ => break,
        }
    }
    Err("litefailed".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_server_must_be_the_same() {
        let mine = Server::parse("https://hub.example.org").unwrap();
        assert_eq!(matches(None, "https://hub.example.org"), "none");
        assert_eq!(matches(Some(&mine), "https://hub.example.org"), "same");
        assert_eq!(matches(Some(&mine), "https://evil.example"), "other");
    }

    #[test]
    fn a_child_does_not_get_an_account_without_the_parent() {
        let store = obsydyn_core::store::Store::open_memory().unwrap();
        let parent = store.add_profile(&obsydyn_core::Profile::full("Sam")).unwrap();
        let kid = store.add_profile(&obsydyn_core::Profile::full("Mika")).unwrap();
        store.set_setting(Some(&kid), "child", "true").unwrap();
        store.set_profile_pin(&parent, "4711").unwrap();
        let a = App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        // the gate online_lite_start goes through before anything else
        let r = rules(&a, kid.0);
        assert!(r.restricted && !r.approved);
        assert_eq!(parent_yes(&a, r, None), Err("parent".into()));
        assert_eq!(parent_yes(&a, r, Some("0000")), Err("parent".into()));
        assert_eq!(parent_yes(&a, r, Some("4711")), Ok(()));
    }
}
