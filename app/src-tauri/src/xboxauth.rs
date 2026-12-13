//! Signing in to Xbox from Obsydyn, the way consoles do: Obsydyn shows a short code, the person
//! enters it at microsoft.com/link on a phone and signs in there. Obsydyn never sees the password.
//! It keeps only the sign-in's refresh token, in its own data folder, to read achievements.
//! Microsoft needs an app registration (a client ID) for this, which only the person can create in their own
//! Azure account: Settings has the steps and a field for the ID (see docs/research/xbox-client-id.md).
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

const SCOPE: &str = "XboxLive.signin offline_access";

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
pub struct Saved { pub refresh: String, pub gamertag: String, #[serde(default)] pub client: String }

#[derive(serde::Serialize)]
pub struct Code { pub user_code: String, pub url: String, pub device_code: String, pub interval: u64, pub expires: u64 }

/// An Azure "Application (client) ID": a GUID. Anything else is refused before it is sent.
pub fn valid_client(c: &str) -> bool {
    let p: Vec<&str> = c.split('-').collect();
    p.len() == 5 && p.iter().zip([8, 4, 4, 4, 12]).all(|(x, n)| x.len() == n && x.chars().all(|c| c.is_ascii_hexdigit()))
}

fn client(c: &str) -> Result<&str, String> {
    let c = c.trim();
    if c.is_empty() { Err("Add your Microsoft app ID first (Settings, Accounts, Xbox)".into()) } else if valid_client(c) { Ok(c) } else { Err("That does not look like an application (client) ID. It is 32 letters and digits in 5 groups.".into()) }
}

/// Microsoft's answer to a failed request, in words the person can act on.
pub fn explain(v: &Value) -> String {
    let d = v["error_description"].as_str().unwrap_or_default();
    let code = v["error"].as_str().unwrap_or_default();
    if d.contains("AADSTS700016") { "Microsoft does not know this app ID. Check that you copied the Application (client) ID.".into() }
    else if d.contains("AADSTS7000218") || d.contains("AADSTS70002") || code == "unauthorized_client" { "In your Azure app, open Authentication and turn on Allow public client flows, then save.".into() }
    else if d.contains("AADSTS50020") || d.contains("AADSTS700025") || d.contains("AADSTS500011") { "In your Azure app, the supported account type must include personal Microsoft accounts.".into() }
    else if d.is_empty() { "Sign-in failed".into() } else { d.lines().next().unwrap_or("Sign-in failed").to_string() }
}

fn form(url: &str, f: &[(&str, &str)]) -> Result<Value, String> {
    match ureq::post(url).timeout(Duration::from_secs(20)).send_form(f) {
        Ok(r) => r.into_json().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(_, r)) => r.into_json::<Value>().map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    }
}

/// Step 1: a code to show on screen.
pub fn start(client_id: &str) -> Result<Code, String> {
    let v = form("https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode", &[("client_id", client(client_id)?), ("scope", SCOPE)])?;
    let st = |k: &str| v[k].as_str().unwrap_or_default().to_string();
    if st("user_code").is_empty() { return Err(explain(&v)) }
    Ok(Code { user_code: st("user_code"), url: st("verification_uri"), device_code: st("device_code"), interval: v["interval"].as_u64().unwrap_or(5), expires: v["expires_in"].as_u64().unwrap_or(900) })
}

/// Step 2, every few seconds: Ok(None) while the person has not finished on the phone.
pub fn poll(client_id: &str, device_code: &str, save_to: &Path) -> Result<Option<String>, String> {
    let v = form("https://login.microsoftonline.com/consumers/oauth2/v2.0/token", &[("client_id", client(client_id)?), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"), ("device_code", device_code)])?;
    match v["error"].as_str() {
        Some("authorization_pending") | Some("slow_down") => return Ok(None),
        Some("expired_token") => return Err("The code ran out. Start again.".into()),
        Some("authorization_declined") => return Err("The sign-in was declined".into()),
        Some(_) => return Err(explain(&v)),
        None => {}
    }
    let refresh = v["refresh_token"].as_str().unwrap_or_default().to_string();
    let access = v["access_token"].as_str().unwrap_or_default();
    let (_, _, gamertag) = xsts(access)?;
    save(save_to, &Saved { refresh, gamertag: gamertag.clone(), client: client(client_id)?.to_string() })?;
    Ok(Some(gamertag))
}

fn post_json(url: &str, body: Value) -> Result<Value, String> {
    match ureq::post(url).timeout(Duration::from_secs(20)).set("x-xbl-contract-version", "1").set("Accept", "application/json").send_json(body) {
        Ok(r) => r.into_json().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(401, r)) => {
            // XSTS tells why: no Xbox profile yet, or a child account that needs a parent's OK
            let x = r.into_json::<Value>().unwrap_or_default()["XErr"].as_u64().unwrap_or(0);
            Err(match x { 2148916233 => "This Microsoft account has no Xbox profile yet. Create one at xbox.com.".into(), 2148916238 => "A child account: a parent needs to allow it at account.microsoft.com/family.".into(), _ => "Xbox did not accept the sign-in".into() })
        }
        Err(e) => Err(e.to_string()),
    }
}

/// Microsoft sign-in to Xbox: (Authorization header, xuid, gamertag).
fn xsts(access: &str) -> Result<(String, String, String), String> {
    let u = post_json("https://user.auth.xboxlive.com/user/authenticate", json!({
        "Properties": { "AuthMethod": "RPS", "SiteName": "user.auth.xboxlive.com", "RpsTicket": format!("d={access}") },
        "RelyingParty": "http://auth.xboxlive.com", "TokenType": "JWT" }))?;
    let user_token = u["Token"].as_str().ok_or("Xbox did not accept the sign-in")?;
    let x = post_json("https://xsts.auth.xboxlive.com/xsts/authorize", json!({
        "Properties": { "SandboxId": "RETAIL", "UserTokens": [user_token] },
        "RelyingParty": "http://xboxlive.com", "TokenType": "JWT" }))?;
    let claims = &x["DisplayClaims"]["xui"][0];
    let (token, uhs) = (x["Token"].as_str().unwrap_or_default(), claims["uhs"].as_str().unwrap_or_default());
    Ok((format!("XBL3.0 x={uhs};{token}"), claims["xid"].as_str().unwrap_or_default().to_string(), claims["gtg"].as_str().unwrap_or_default().to_string()))
}

pub fn load(p: &Path) -> Option<Saved> { std::fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok()) }
fn save(p: &Path, s: &Saved) -> Result<(), String> {
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    std::fs::write(p, serde_json::to_string(s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
pub fn sign_out(p: &Path) { let _ = std::fs::remove_file(p); }

/// A fresh sign-in from the saved one: (Authorization header, xuid). Keeps the new refresh token.
pub fn session(p: &Path) -> Result<(String, String), String> {
    let saved = load(p).ok_or("Not signed in to Xbox")?;
    let v = form("https://login.microsoftonline.com/consumers/oauth2/v2.0/token", &[("client_id", client(&saved.client)?), ("grant_type", "refresh_token"), ("refresh_token", &saved.refresh), ("scope", SCOPE)])?;
    let Some(access) = v["access_token"].as_str() else { return Err(if v["error"].is_null() { "The Xbox sign-in ran out. Sign in again.".into() } else { explain(&v) }) };
    let (auth, xuid, gt) = xsts(access)?;
    let refresh = v["refresh_token"].as_str().map(|s| s.to_string()).unwrap_or(saved.refresh);
    save(p, &Saved { refresh, gamertag: if gt.is_empty() { saved.gamertag } else { gt }, client: saved.client })?;
    Ok((auth, xuid))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_guid_counts_as_a_client_id() {
        assert!(valid_client("3f2b8c1e-5a4d-4e9f-8a1b-0c2d3e4f5a6b"));
        assert!(!valid_client("") && !valid_client("not-a-guid") && !valid_client("3f2b8c1e-5a4d-4e9f-8a1b-0c2d3e4f5a6bX") && !valid_client("3f2b8c1e5a4d4e9f8a1b0c2d3e4f5a6b"));
        assert!(client("").unwrap_err().contains("app ID"));
        assert!(client("../x").is_err());
    }

    #[test]
    fn explains_microsofts_errors() {
        assert!(explain(&json!({ "error": "unauthorized_client", "error_description": "AADSTS70002: The client application must be marked as 'mobile.'" })).contains("public client flows"));
        assert!(explain(&json!({ "error": "invalid_request", "error_description": "AADSTS700016: Application with identifier 'x' was not found" })).contains("does not know"));
        assert_eq!(explain(&json!({})), "Sign-in failed");
        assert_eq!(explain(&json!({ "error_description": "Something else\r\nTrace ID: 1" })), "Something else");
    }

    #[test]
    fn a_saved_sign_in_from_before_keeps_loading() {
        let s: Saved = serde_json::from_str(r#"{"refresh":"r","gamertag":"g"}"#).unwrap();
        assert!(s.client.is_empty());
    }
}
